# Телефон за SMS-провайдером, одна форма реєстрації, статичний логотип (feat-351, feat-352) — покроковий task list

Джерело: [`register-identifier-plan.md`](./register-identifier-plan.md) (рішення Р1–Р3, «Зміни по
файлах», «Тести», «Definition of Done»). Зріз: `dev` @ `117e5391`. Номери рядків — на момент
написання, шукати за змістом. Шляхи бекенда — від `packages/backend/`, фронтенда — від
`packages/frontend/`, якщо не вказано інше.

## Правила виконання

- Дві фічі, дві гілки, два PR у `dev` (правила `AGENTS.md`):
    - `feat-351` — гілка `feat/feat-351-auth-methods`, задачі A0–A12;
    - `feat-352` — гілка `feat/feat-352-register-form`, задачі B0–B10; стартує лише коли
      `feat-351` — `done` (залежність у реєстрі).
- Старт кожної фічі — окремий координаційний PR, що ставить `in_progress`; закриття — PR
  «Mark feat-XXX done». `feature_list.json` на гілці фічі не редагується.
- Кожна задача — окремий коміт (або кілька), що закінчується зеленою вузькою перевіркою, вказаною
  в задачі.
- Тест пишеться перед кодом там, де поведінка нова (A2–A6, A8, B2, B3, B5): спершу червоний тест,
  потім код.
- У A2–A3 поведінка сервісів не змінюється (аліас `phoneAuthEnabled` дорівнює сирому
  `AUTH_PHONE_ENABLED`), бекенд-тести зелені. Перемикання споживачів на `phoneSms` і оновлення
  фікстур, що вмикають телефон без провайдера, — разом в A4. Між A8 і A9 падають e2e
  mock-сценарії реєстрації — зелені після A9.
- `make check` запускати послідовно, не паралельно в кількох worktree.

## Порядок

### feat-351

| #   | Задача                                                                      | Рішення плану | Залежить від |
| --- | --------------------------------------------------------------------------- | ------------- | ------------ |
| A0  | Старт: реєстр (feat-351, feat-352), гілка, базова лінія                     | —             | —            |
| A1  | Реєстр SMS-провайдерів без імпортів, фабрика з аргументами                  | Р1            | A0           |
| A2  | `config/auth.ts`: `smsProviderName`, `phonePasswordLogin`, `phoneSms`       | Р1            | A1           |
| A3  | `validate-runtime-config.ts`: невідомий провайдер, OTP-ключ, попередження   | Р1            | A2           |
| A4  | Сервіси на дві можливості; оновлення SMS-фікстур тестів                     | Р1            | A3           |
| A5  | `GET /auth/methods`: shared-схема, контракт, контролер, маршрут             | Р1            | A2           |
| A6  | `useAuthMethods`: кеш, два таймаути, повтори                                | Р1            | A5           |
| A7  | Споживачі на фронтенді; видалення `VITE_AUTH_PHONE_ENABLED`                 | Р1            | A6           |
| A8  | Модалка реєстрації: стан завантаження, стабільний режим                     | Р1            | A7           |
| A9  | E2E mock: `/auth/methods`, прямий `/register`, комбінації можливостей       | Р1            | A8           |
| A10 | Збірка й CI: `Dockerfile`, `package.json`, Playwright, `e2e-extra.yml`      | Р1            | A7           |
| A11 | Документація                                                                | Р1            | A4–A10       |
| A12 | Фінальні перевірки, evidence, `review`; після мерджу — «Mark feat-351 done» | —             | усі          |

A1→A2→A3→A4 — ланцюжок бекенда; A5 можна робити паралельно з A3–A4 (потрібен лише A2). A10
незалежна від A8–A9.

### feat-352

| #   | Задача                                                                          | Рішення плану | Залежить від    |
| --- | ------------------------------------------------------------------------------- | ------------- | --------------- |
| B0  | Старт: гілка, базова лінія                                                      | —             | feat-351 `done` |
| B1  | Р3: статичний логотип                                                           | Р3            | B0              |
| B2  | `classifyIdentifier`, `isInternationalPhone`; формат `+` у логіні й відновленні | Р2            | B0              |
| B3  | `useRegisterPhone`: машина станів confirm → complete, перевірка сесії           | Р2            | B0              |
| B4  | `RegisterForm.vue`, `RegisterPhoneCode.vue`                                     | Р2            | B2, B3          |
| B5  | `AuthModals.vue`: без `choice`, epoch, перехід у вхід                           | Р2            | B4              |
| B6  | Локалі й стилі                                                                  | Р2            | B5              |
| B7  | E2E mock і CSP                                                                  | Р2, Р3        | B1, B5, B6      |
| B8  | Документація                                                                    | Р2, Р3        | B1, B5          |
| B9  | Фінальні перевірки, evidence, `review`                                          | —             | усі             |
| B10 | Після мерджу: «Mark feat-352 done»                                              | —             | B9              |

B1, B2 і B3 незалежні між собою.

---

# feat-351

## A0 · Старт

- [ ] `git fetch`, `git show origin/dev:feature_list.json`: id `feat-351` і `feat-352` вільні.
- [ ] Координаційна гілка `chore/feat-351-352-register` від `origin/dev`:
    - у `feature_list.json` два записи: `feat-351` (`in_progress`, без залежностей) і `feat-352`
      (`not-started`, `dependencies: ["feat-351"]`), owner, branch, посилання на план;
    - `docs/plan/register-identifier-plan.md` і цей файл;
    - PR у `dev`, мердж.
- [ ] Гілка `feat/feat-351-auth-methods` від `origin/dev`.
- [ ] `feature-state/feat-351/progress.md` і `session-handoff.md`.
- [ ] `./init.sh` зелений; інакше записати збій у `progress.md` і зупинитися.
- [ ] Базова лінія в `progress.md`: кількість тестів `pnpm --filter backend test`,
      `pnpm --filter frontend test`, `make test-pg` (виконані / пропущені),
      `pnpm --filter frontend test:e2e`.
- [ ] Інвентаризація для A4/A7/A10 (записати списки в `progress.md`):
    - `grep -rn "phoneAuthEnabled" packages/backend/src`;
    - `grep -rln "AUTH_PHONE_ENABLED" packages/backend/src` (spec/test-файли);
    - `grep -rn "VITE_AUTH_PHONE_ENABLED\|isPhoneAuthEnabled" . --exclude-dir=node_modules --exclude-dir=dist*`.

**Перевірка:** `init.sh` зелений, базова лінія й списки записані.

## A1 · Реєстр SMS-провайдерів

Файли: `src/app/services/auth/sms-providers.ts` (новий),
`src/app/services/auth/sms-verification-provider.ts`, тест поруч.

- [ ] Тести (червоні): `isSmsProviderName('fake')` — `true`; `'Fake'`, `'twilo'`, `''`,
      `'unsupported'` — `false`; `createSmsVerificationProvider(null, …)` відхиляє відправку;
      `createSmsVerificationProvider('fake', '123456')` повертає код `123456`.
- [ ] `sms-providers.ts`: `SMS_PROVIDER_NAMES = ['fake'] as const`, `SmsProviderName`,
      `isSmsProviderName`. **Жодних імпортів**; коментар у шапці модуля про це правило і чому
      (цикл з `config/auth.ts`).
- [ ] `sms-verification-provider.ts`: `createSmsVerificationProvider(name, fakeCode)`;
      `smsVerificationProvider` і `fakeSmsVerificationProvider` експортуються в тій самій формі
      (поки що фабрика викликається з `authConfig.smsProvider === 'fake' ? 'fake' : null` —
      перемикання на `smsProviderName` в A2).

**Перевірка:** `pnpm --filter backend test -- sms-providers sms-verification-provider`; наявні
тести з підміною `smsVerificationProvider` зелені.

## A2 · Можливості в конфігу

Файли: `src/config/auth.ts`, тест конфігу.

- [ ] Тести (червоні), таблиця `AUTH_PHONE_ENABLED` × `AUTH_SMS_PROVIDER`:
      `false`+`fake` → обидві `false`; `true`+`unsupported` → `phonePasswordLogin: true`,
      `phoneSms: false`; `true`+`fake` → обидві `true`; `true`+`twilo` → `smsProviderName: null`,
      `smsProviderRaw: 'twilo'` (помилку дає A3).
- [ ] `auth.ts` імпортує лише `sms-providers.ts`: `smsProviderRaw`, `smsProviderName`,
      `phonePasswordLogin`, `phoneSms`. `phoneAuthEnabled` поки **лишається з чинним значенням**:
      тимчасовий аліас `phoneAuthEnabled = phonePasswordLogin` (тобто сирий `AUTH_PHONE_ENABLED`)
      з `// TODO(feat-351, A4)`. Поведінка споживачів у A2 не змінюється, чинні тести
      (`validate-runtime-config.spec.ts:591` — `AUTH_PHONE_ENABLED=yes` → `phoneAuthEnabled === true`
      без провайдера) лишаються зеленими. Перенесення споживачів і видалення аліасу — A4.
- [ ] Фабрика з A1 читає `authConfig.smsProviderName`.

**Перевірка:** `pnpm --filter backend test` (увесь набір зелений — поведінка не змінилась);
`pnpm --filter backend typecheck`.

## A3 · Валідація запуску

Файли: `src/app/start/validate-runtime-config.ts`, `validate-runtime-config.spec.ts`.

- [ ] Тести (червоні):
    - `AUTH_SMS_PROVIDER=twilo` → помилка старту з переліком `fake, unsupported`;
    - `AUTH_SMS_PROVIDER=Fake` → та сама помилка;
    - `AUTH_PHONE_ENABLED=true` + `unsupported` → старт успішний, `logger.warn` з текстом про
      вхід паролем без SMS; OTP-ключ **не** вимагається;
    - `AUTH_PHONE_ENABLED=true` + `fake` (+ `ALLOW_FAKE`, код) без OTP-ключа → помилка, як зараз.
- [ ] Наявні тести OTP-ключа (`validate-runtime-config.spec.ts:40, 51, 63`) — додати
      `AUTH_SMS_PROVIDER=fake`, `AUTH_SMS_PROVIDER_ALLOW_FAKE=true`, `AUTH_FAKE_SMS_CODE`.
- [ ] Код: перевірка імені провайдера першою; OTP-перевірка за `phoneSms`; попередження.

**Перевірка:** `pnpm --filter backend test -- validate-runtime-config`.

## A4 · Сервіси й фікстури

Файли: `src/app/services/auth/auth-service.ts`, `password-reset-service.ts`,
`mfa/mfa-account.ts`, unit- і PG-тести.

- [ ] Тест (червоний), PG: акаунт лише з телефоном, `phonePasswordLogin: true`,
      `phoneSms: false` — вхід номером і паролем успішний; старт відновлення за SMS — відмова;
      `hasRecoveryContactOf` — `false`; реєстрація телефоном — відмова.
- [ ] Заміна прапорця за таблицею Р1: `resolveLoginKey` → `phonePasswordLogin`;
      `assertPhoneAuthEnabled` (реєстрація, прив'язка), `password-reset-service.ts:217, 478`,
      `hasRecoveryContactOf` → `phoneSms`. Видалити тимчасовий аліас з A2.
- [ ] Тести, що читають `authConfig.phoneAuthEnabled`, — на відповідний прапорець:
      `validate-runtime-config.spec.ts:591-600` (`AUTH_PHONE_ENABLED=yes|no…`) →
      `phonePasswordLogin`; плюс перевірка `phoneSms === false` без провайдера.
- [ ] Unit-фікстури, що задають лише `AUTH_PHONE_ENABLED=true` (список з A0:
      `auth-phone-foundation.spec.ts`, `auth-service.contract.spec.ts`,
      `auth-service.throttle-contract.spec.ts`, `password-reset-service.spec.ts`,
      `password-reset-service.contract.spec.ts`, `password-reset-service.throttle-contract.spec.ts`)
      — додати `fake`-провайдера.
- [ ] PG-тести, що ставлять `authConfig.phoneAuthEnabled = true` (`sms-attempt-race`,
      `register-link-phone-sms-budget`, `register-race`, `phone-link-audit`,
      `reset-phone-sms-budget`, `sign-in-audit`, `phone-reset-transaction`) — на
      `phoneSms`/`phonePasswordLogin`, з відновленням у `afterEach`.

**Перевірка:** `pnpm --filter backend test`, `pnpm --filter backend typecheck`, `make test-pg`
(виконані / пропущені — у `progress.md`); `grep -rn "phoneAuthEnabled" packages/backend/src` порожній.

## A5 · `GET /auth/methods`

Файли: `packages/shared/src/responses/…`, `packages/shared/src/contracts/…`, реєстр схем,
контролер, `src/app/routes/http-routes.ts`, тести маршрутів. Порядок шарів — скіл
`backend-feature` / `documentation/en/backend/adding-a-feature.md`.

- [ ] Тести (червоні):
    - відповідь `{ status: 'success', phoneSms, phonePasswordLogin }` у трьох комбінаціях;
    - запит без cookie і без CSRF-токена → 200, у відповіді немає `Set-Cookie`;
    - перевищення ліміту → 429;
    - `route-contracts.spec.ts`, `route-access.spec.ts` — маршрут публічний.
- [ ] Схема `AuthMethodsResponse`, контракт `authContracts.methods` (`get`, `/auth/methods`),
      реєстр схем.
- [ ] Контролер — лише читає `authConfig`, без сервісу.
- [ ] Окрема група в `http-routes.ts` **без** `session_web` і `csrf_guard`,
      `rateLimit: { windowMs: 60_000, maxRequests: 60 }`, опис з посиланням на feat-351.
- [ ] `pnpm --filter shared build`.

**Перевірка:** `pnpm --filter backend test -- route auth-methods`; `make check-static`.

## A6 · `useAuthMethods`

Файли: `src/composables/useAuthMethods.ts` (новий), `src/utils/api.ts` (`authApi.getAuthMethods`),
`src/composables/__tests__/useAuthMethods.spec.ts`.

- [ ] Тести (червоні), з фейковим таймером:
    - успіх → `ready`, значення з відповіді;
    - помилка → `failed`, обидві `false`;
    - **запит без відповіді** → через 8 с `AbortSignal.timeout` → `failed`;
    - після `failed` повтор через 3 с без нового виклику composable; успіх → `ready`, споживач,
      що вже змонтований, бачить нові значення;
    - повтор на `focus` / `online` вікна, поки `failed`;
    - кілька споживачів → один запит;
    - `whenSettled(1500)`: резолвиться відповіддю, помилкою або спрацюванням вікна; спрацювання
      вікна **не** змінює `status` (лишається `loading`, пізня відповідь переводить у `ready`);
    - `resetAuthMethods()` для тестів.
- [ ] Реалізація за зразком `useOAuthProviders.ts` з відмінностями з плану (Р1, «Фронтенд»).

**Перевірка:** `pnpm --filter frontend test -- useAuthMethods`.

## A7 · Споживачі на фронтенді

Файли: `src/views/Login.vue`, `src/components/auth/LoginForm.vue`, `ForgotPasswordFlow.vue`,
`src/components/AuthModals.vue`, `src/components/account/AccountContactLinking.vue`,
`src/utils/phone-auth.ts`, `src/env.d.ts`, unit-тести компонентів.

- [ ] Тести (червоні) для трьох комбінацій (`false/false`, `true/false`, `true/true` —
      `phonePasswordLogin/phoneSms`):
    - `LoginForm`: лейбл і валідація «Email або телефон» за `phonePasswordLogin`; лейбл
      оновлюється при відповіді, введене не губиться;
    - `ForgotPasswordFlow`: гілка SMS лише при `phoneSms`; при `true/false` номер → повідомлення
      «відновлення за телефоном недоступне», запиту немає;
    - `AccountContactLinking`: блок телефону лише при `phoneSms`.
- [ ] `Login.vue`: виклик `useAuthMethods()` у `setup`, **до** спостерігача маршруту.
- [ ] Перевести споживачів; `AuthModals.vue` — крок `choice` поки лишається, але лише при
      `phoneSms` (повністю прибирається в feat-352).
- [ ] Видалити `src/utils/phone-auth.ts` і `VITE_AUTH_PHONE_ENABLED` з `src/env.d.ts:47`.
- [ ] Локалі: повідомлення «відновлення за телефоном недоступне, зверніться в підтримку» (`en`,
      `uk`, `pl`).

**Перевірка:** `pnpm --filter frontend test`; `pnpm --filter frontend typecheck`;
`grep -rn "isPhoneAuthEnabled\|VITE_AUTH_PHONE_ENABLED" packages/frontend/src` порожній.

## A8 · Модалка реєстрації під час завантаження

Файли: `src/components/AuthModals.vue`, `src/components/__tests__/AuthModals.spec.ts`,
`src/assets/auth-forms.css` (скелетон).

- [ ] Тести (червоні):
    - відкриття при `loading` → стан завантаження (без полів); відповідь `phoneSms: true` до
      1,5 с → крок вибору; спрацювання вікна → форма email;
    - помилка → форма email;
    - **відповідь після початку введення** у формі email → форма не перемикається, ім'я / email /
      пароль / згода на місці; закриття і повторне відкриття → режим з нової відповіді.
- [ ] Режим фіксується один раз — після `whenSettled(1500)` — і не стежить за `useAuthMethods`
      далі.
- [ ] Скелетон: та сама висота, що в першого кроку, `aria-busy="true"`, без анімації при
      `prefers-reduced-motion`.

**Перевірка:** `pnpm --filter frontend test -- AuthModals`.

## A9 · E2E mock

Файли: `e2e/mock/support.ts`, `e2e/mock/register.spec.ts`, `e2e/mock/auth-look.spec.ts`,
`e2e/mobile-layout.spec.ts`, інші mock-сценарії автентифікації.

- [ ] `support.ts`: маршрут `GET /auth/methods` поряд з OAuth providers; дефолт обидві `true`;
      хелпер для перевизначення і затримки відповіді.
- [ ] Нові сценарії:
    - **прямий перехід на `/register`** із затриманою (наприклад, 800 мс) відповіддю
      `phoneSms: true` → спершу стан завантаження, потім крок вибору;
    - прямий `/register` із затримкою понад вікно → форма email;
    - `phoneSms: false, phonePasswordLogin: false` → реєстрація лише email, логін «Email»;
    - `phoneSms: false, phonePasswordLogin: true` → логін «Email або телефон», у «Забули пароль»
      немає SMS.
- [ ] Наявні сценарії, які спирались на `VITE_AUTH_PHONE_ENABLED=true` збірки mock, — на
      дефолтну відповідь mock-маршруту.

**Перевірка:** `pnpm --filter frontend test:e2e` (проєкт `mock` і решта) зелений.

## A10 · Збірка й CI

Файли: `Dockerfile`, `packages/frontend/package.json`, `packages/frontend/playwright.config.ts`,
`.github/workflows/e2e-extra.yml`.

- [ ] `Dockerfile:54, 65` — прибрати `ARG`/`ENV VITE_AUTH_PHONE_ENABLED`.
- [ ] `packages/frontend/package.json:17, 20` — прибрати `VITE_AUTH_PHONE_ENABLED=false` зі
      скриптів `test:e2e:live:build*`.
- [ ] `playwright.config.ts:191` — прибрати змінну з `env` mock-сервера.
- [ ] `e2e-extra.yml:107` — прибрати `VITE_AUTH_PHONE_ENABLED`; для `phone-auth: true` додати
      `AUTH_SMS_PROVIDER=fake`, `AUTH_SMS_PROVIDER_ALLOW_FAKE=true`, `AUTH_FAKE_SMS_CODE`; для
      `false` — `AUTH_SMS_PROVIDER=unsupported`.
- [ ] **Один** ручний запуск workflow на гілці:
      `gh workflow run e2e-extra.yml --ref feat/feat-351-auth-methods` — він створює всі jobs
      матриці. Перевірити результати jobs обох значень `phone-auth` (`true` і `false`); посилання
      на запуск і назви jobs — у `progress.md`.
- [ ] Локально: `docker build` образу без аргументу (збірка не падає);
      `pnpm --filter frontend test:e2e:live:build` (якщо доступний локальний прод-стек).

**Перевірка:** активних посилань на змінну в коді, збірці й CI немає —
`git grep -n "VITE_AUTH_PHONE_ENABLED" -- packages Dockerfile .github scripts ':!*.md'` порожній
(історичні записи `evidence` у `feature_list.json` і `docs/plan/` не рахуються і не змінюються);
jobs обох значень `phone-auth` зелені.

## A11 · Документація

Обидві локалі (`documentation/` і `documentation/en/`), однакові файли.

- [ ] `backend/auth.md` — `GET /auth/methods` (без сесії й CSRF, ліміт); дві можливості телефону;
      акаунти лише з телефоном без провайдера.
- [ ] `backend/configuration.md` — `AUTH_PHONE_ENABLED`, `AUTH_SMS_PROVIDER` (реєстр, невідома
      назва — помилка старту, попередження без провайдера).
- [ ] `backend/mfa.md` — телефон як контакт відновлення лише з SMS.
- [ ] `frontend/index.md` — прибрати рядок `VITE_AUTH_PHONE_ENABLED`; описати `useAuthMethods`
      (fail closed, таймаути, повтори, стан завантаження модалки).
- [ ] `guide/getting-started.md`, `backend/deployment.md`, `backend/testing.md`,
      `reference/scripts.md` — прибрати `VITE_AUTH_PHONE_ENABLED`; локальний телефон —
      `AUTH_SMS_PROVIDER=fake` (+ `ALLOW_FAKE`, код).
- [ ] `packages/frontend/README.md:87`, `packages/backend/.env.example:249-268` — коментарі.

**Перевірка:** `pnpm docs:build && pnpm docs:verify`;
`git grep -n "VITE_AUTH_PHONE_ENABLED" -- documentation packages/frontend/README.md packages/backend/.env.example`
порожній. `feature_list.json` (історичне `evidence`) і `docs/plan/` поза пошуком.

## A12 · Фінальні перевірки, `review`, закриття

- [ ] `make check` зелений.
- [ ] `make test-pg` — виконані / пропущені (з `PG_TEST_URL`).
- [ ] `pnpm --filter frontend test:e2e` зелений.
- [ ] `pnpm docs:build && pnpm docs:verify` зелені.
- [ ] Запуски `e2e-extra` (A10) — посилання.
- [ ] Ручна перевірка (записати в `progress.md`):
    - `AUTH_PHONE_ENABLED=true` + `fake`: прямий `/register` — крок з телефоном; **реєстрація
      телефоном через чинний крок вибору пройдена до кінця на реальному бекенді**: «Continue with
      phone» → `start` → код `AUTH_FAKE_SMS_CODE` → `confirm` → ім'я і пароль → `complete` →
      користувач увійшов (це підтверджує, що feat-351 зберегла чинний сценарій до переробки
      форми); потім вихід, вхід цим номером і паролем, відновлення пароля за SMS, прив'язка
      телефону в іншому акаунті;
    - `true` + `unsupported`: попередження в лозі; телефону немає в реєстрації, відновленні й
      акаунті; логін «Email або телефон», телефонний акаунт входить номером;
    - `AUTH_SMS_PROVIDER=twilo`: бекенд не стартує, помилка зрозуміла.
- [ ] Evidence of Completion у `progress.md`; коміт і push гілки.
- [ ] PR реалізації в `dev`; координаційний PR `feat-351` → `review`.
- [ ] Після мерджу: PR «Mark feat-351 done» — статус `done`, `evidence` (коміт злиття в `dev`,
      кількості тестів, запуски `e2e-extra`), видалити `feature-state/feat-351/`.

---

# feat-352

## B0 · Старт

- [ ] `git show origin/dev:feature_list.json`: `feat-351` — `done`, `feat-352` — `not-started`.
- [ ] Координаційний PR: `feat-352` → `in_progress`, мердж.
- [ ] Гілка `feat/feat-352-register-form` від `origin/dev`; `feature-state/feat-352/progress.md`,
      `session-handoff.md`.
- [ ] `./init.sh` зелений.
- [ ] Базова лінія: кількість тестів `pnpm --filter frontend test` і `test:e2e`; знімки
      `e2e-visual` сторінки входу й модалки реєстрації (якщо є) на базовому коміті, машина й ОС —
      у `progress.md`.

**Перевірка:** `init.sh` зелений, базова лінія записана.

## B1 · Р3: статичний логотип

Файли: `src/views/Login.vue`, `src/views/__tests__/Login.spec.ts` (або наявний spec сторінки),
`e2e/mock/auth-look.spec.ts`.

- [ ] Тест (червоний): перший рендер `Login.vue` (без таймерів) містить повний
      `PRODUCT.logoText` у `.logo` і не містить `.cursor`.
- [ ] Прибрати `logoText`-ref, `typingComplete`, `typeWriter` / `setTimeout`, гілку
      `prefers-reduced-motion`, `<span class="cursor">`, стилі `.cursor`,
      `.typing-complete .cursor`, `@keyframes blink`, `@keyframes fadeOut` і їхній
      `@media (prefers-reduced-motion)`. `checkAndShowModal()` і OAuth-помилки не чіпати.
- [ ] `auth-look.spec.ts:144-155` — замінити на перевірку статичного логотипа (або видалити,
      якщо unit-тесту досить).

**Перевірка:** `pnpm --filter frontend test -- Login`;
`grep -nE "typeWriter|typingComplete|class=\"cursor\"|\.cursor\b|@keyframes (blink|fadeOut)" src/views/Login.vue`
порожній (CSS-властивість `cursor: pointer` у стилях кнопок, `Login.vue:463`, лишається і пошуком
не ловиться).

## B2 · Класифікатор і формат `+`

Файли: `src/utils/auth-identifiers.ts`, `src/utils/__tests__/auth-identifiers.spec.ts`,
`src/components/auth/LoginForm.vue`, `ForgotPasswordFlow.vue`, їхні тести.

- [ ] Тести (червоні) `classifyIdentifier`: email; `+380 (67) 123-45-67` → phone; `0671234567` →
      phone; `a+123456@x.io` → email; **`abc 1234567 xyz` → invalid**; `''` → invalid; `abc`,
      `12` → invalid. `isInternationalPhone`: з `+` / без.
- [ ] Реалізація: email першим; телефон — `/^\+?[\d\s()\-]{6,}$/` після `trim`.
      `looksLikePhoneNumber` у `shared` не змінювати.
- [ ] Тести (червоні) логіну й відновлення: номер без `+` → підказка
      `auth.phoneInternationalHint`, запиту немає; з `+` — запит.
- [ ] `LoginForm.vue`, `ForgotPasswordFlow.vue` → `classifyIdentifier` + `isInternationalPhone`;
      плейсхолдер з прикладом `+…`.

**Перевірка:** `pnpm --filter frontend test -- auth-identifiers LoginForm ForgotPassword`.

## B3 · `useRegisterPhone`

Файли: `src/composables/useRegisterPhone.ts` (новий), тест поруч. Залежності (API, перевірка
сесії через `mainApi.init`, час) — параметрами, щоб тести не залежали від транспорту.

- [ ] Тести (червоні), по рядку таблиці плану на кожен:
    - `confirm` успіх → одразу `complete` → `signed-in`;
    - `confirm` невірний код / 429 → лишаємось на `code`, помилка;
    - `confirm` втрачена відповідь → стан «не вдалося перевірити код»; «Надіслати новий код»
      неактивна до `resendAvailableAt`, потім викликає `registerPhoneStart`;
    - `complete` 422 `validation_failed` → помилки полів з `details.issues`; повторний сабміт з
      тим самим номером → **лише** `complete`;
    - зміна ідентифікатора після підтвердження → підтвердження скинуто, сабміт → `registerPhoneStart`;
    - `complete` 409: сесія `own` → `signed-in`; інакше → подія «до входу з номером»;
    - `complete` 400 «challenge must be confirmed» / «same session»: `own` → `signed-in`;
      інакше → «підтвердження застаріло», сабміт → `registerPhoneStart`, без пропозиції увійти;
    - `complete` мережа / 5xx / таймаут: `own` → `signed-in`; `anonymous` → «Повторити» → лише
      `complete`; `other` (інший `user.phone`) → повідомлення, реєстрація не успішна;
      `unknown` (`/main/init` впав) → «Перевірити ще раз» → лише `/main/init`;
    - `/main/init` 401 → `anonymous`;
    - `expiresAt` минув → сабміт → `registerPhoneStart`;
    - **epoch**: зміна epoch під час `confirm` → відповідь ігнорується, `complete` не викликається;
      зміна epoch під час `registerPhoneStart` → стан `code` не встановлюється; зміна epoch під час
      `complete` → успіх не викликає `signed-in`, помилка не змінює стан; зміна epoch під час
      перевірки сесії (`/main/init`) → результат ігнорується (ні `signed-in`, ні подія «до входу»).
- [ ] Реалізація: стан `form | code | confirmed | checking-session | outcome-unknown | other-account`;
      збережене підтвердження `{ challengeId, phone, expiresAt, resendAvailableAt }`, порівняння
      номерів після нормалізації (без пробілів, дужок, дефісів).

**Перевірка:** `pnpm --filter frontend test -- useRegisterPhone`.

## B4 · Компоненти форми

Файли: `src/components/auth/RegisterForm.vue` (новий), `RegisterPhoneCode.vue` (новий), їхні
тести. Старі `RegisterEmailForm.vue`, `RegisterPhoneFlow.vue` у B4 **лишаються** — їх імпортує
`AuthModals.vue` до B5; видаляються в B5 разом із перемиканням модалки.

- [ ] Тести (червоні):
    - **режим лише email** (`phoneSms: false`): поле має `type="email"`, лейбл «Email»; введений
      номер → `auth.errorEmailInvalid`, жодного запиту `registerPhoneStart`;
    - режим з телефоном: `type="text"` (з `inputmode="email"` не ставити — номер теж вводиться),
      лейбл «Email або телефон»;
    - **OAuth і згода**: кнопки `SocialAuthButtons` видимі й активні одразу, без введення
      ідентифікатора; клік без згоди → помилка згоди, редиректу немає (`window.location` не
      змінюється); клік зі згодою → редирект (поведінка `intercept-click` з
      `RegisterEmailForm.vue:96-103` переноситься без змін).
- [ ] `RegisterForm.vue`: поле ідентифікатора (лейбл і тип за `phoneSms`), ім'я, пароль,
      підтвердження, згода, `SocialAuthButtons intercept-click`, «Вже є акаунт? Увійти». Кнопка:
      «Створити акаунт» / «Надіслати код» за `classifyIdentifier`. Email → `registerEmail` (як у
      `RegisterEmailForm`); телефон → `useRegisterPhone`. Помилки полів з 422 — біля полів.
- [ ] `RegisterPhoneCode.vue`: поле коду, «Підтвердити», «Назад», «Надіслати новий код»
      (неактивна до `resendAvailableAt`), стани «Повторити» / «Перевірити ще раз» /
      «інший акаунт».
- [ ] id полів: `#register-identifier` (замість `#register-email`), решта як були. Тести a11y
      нових компонентів (лейбли, `aria-describedby`, `role="alert"`) — у їхніх spec-файлах;
      `form-a11y.spec.ts` для старих форм переводиться в B5.

**Перевірка:** `pnpm --filter frontend test` (нові компоненти протестовані, старі форми й модалка
працюють як раніше); `pnpm --filter frontend typecheck`.

## B5 · `AuthModals.vue`

Файли: `src/components/AuthModals.vue`, `src/components/__tests__/AuthModals.spec.ts`.

- [ ] Тести (червоні):
    - з `phoneSms` модалка відкривається одразу на `RegisterForm` (кроку вибору немає);
    - «Назад» з коду → форма зі збереженим введеним; повторне відкриття скидає все;
    - **«Назад» під час `confirm`** (без закриття) → `complete` не викликається;
    - **відповідь `registerPhoneStart` після закриття й повторного відкриття** → нова модалка
      лишається на формі;
    - **пізні відповіді після закриття й повторного відкриття** — для кожного з `registerEmail`
      (успіх з `user`, успіх з повідомленням strict-реєстрації, помилка), `registerPhoneComplete`
      (успіх, 409, мережева помилка) і перевірки сесії `/main/init` (`own`, `anonymous`): нова
      модалка не закривається, її стан і помилки не змінюються, `auth-success` / `close` не
      емітяться, `router.push` / `replace` не викликається;
    - подія «до входу з номером» → модалка входу з підставленим `loginIdentifier` і
      повідомленням;
    - стан завантаження з A8 зберігся.
- [ ] В одному коміті: перемкнути модалку на `RegisterForm` / `RegisterPhoneCode`, **видалити**
      `RegisterEmailForm.vue` і `RegisterPhoneFlow.vue`, перевести
      `src/components/auth/__tests__/form-a11y.spec.ts` на нові компоненти.
- [ ] Прибрати режим `choice` і його розмітку; `RegisterMode = 'loading' | 'form' | 'code'`;
      `registerEpoch` зростає при відкритті, закритті й «Назад»; стан форми живе поверх
      `v-show` (або в `AuthModals`), щоб «Назад» не втрачав введене.

**Перевірка:** `pnpm --filter frontend test` (зокрема `AuthModals`, `form-a11y`);
`pnpm --filter frontend typecheck`;
`git grep -n "RegisterEmailForm\|RegisterPhoneFlow" packages/frontend/src` порожній.

## B6 · Локалі й стилі

Файли: `src/locales/{en,uk,pl}.ts`, `src/assets/auth-forms.css`.

- [ ] Видалити `registerChoiceDescription`, `continueWithEmail`, `continueWithPhone`,
      `phoneCountryOptional` (перевірити `grep`, що більше не вживаються), а також ключі кроку
      «ім'я і пароль» телефонної реєстрації, якщо їх більше ніде немає.
- [ ] Додати: `auth.emailOrPhone` (якщо немає), `auth.phoneInternationalHint`,
      «Не вдалося перевірити код», «Надіслати новий код», «Підтвердження номера застаріло»,
      «Акаунт з цим номером уже існує, увійдіть», «У цьому браузері виконано вхід в інший
      акаунт», «Повторити», «Перевірити ще раз» — у трьох мовах.
- [ ] Видалити `.auth-choice-grid`.

**Перевірка:** `pnpm --filter frontend test` (тест повноти локалей, якщо є);
`grep -rn "continueWithEmail\|registerChoice\|auth-choice-grid" src` порожній.

## B7 · E2E mock і CSP

Файли: `e2e/mock/register.spec.ts` (рядки 14, 49, 66, 241, 416), `e2e/mock/support.ts:207`,
`e2e/mobile-layout.spec.ts:46`, `e2e/mock/auth-contrast.spec.ts:38-39`,
`e2e/mock/auth-look.spec.ts:108, 135`, `e2e/mock/modal-scroll-lock.spec.ts:117`,
`e2e/mock/modal-state.spec.ts:70-123`, `e2e-csp/csp.spec.ts:99`,
**`e2e-live/registration.spec.ts:24`** (окремий конфіг, звичайний `test:e2e` його не запускає).

- [ ] Прибрати кліки «Continue with email/phone»; поле `#register-email` → `#register-identifier`
      у всіх наборах: `e2e/`, `e2e-csp/`, `e2e-live/`. Перевірка охоплення:
      `git grep -n "register-email\|Continue with" packages/frontend/e2e*` порожній.
- [ ] Сценарії `register.spec.ts`:
    - email → `registerEmail` (strict і ні);
    - телефон `+…` → крок коду → код → вхід (confirm + complete одним кроком);
    - номер без `+` → підказка, запиту немає;
    - 422 на `complete` → помилка біля пароля; виправлення → лише `complete` (перевірити
      лічильник запитів mock);
    - 409 на `complete` → модалка входу з номером;
    - «Назад» з коду → введене на місці.
- [ ] `auth-contrast.spec.ts` — контраст основної кнопки форми замість двох кнопок вибору.
- [ ] `e2e-csp/csp.spec.ts:99` — прибрати клік `/email/i`, поле `#register-identifier`.
- [ ] `e2e-visual`: перезняти знімки сторінки входу / модалки реєстрації, порівняти з базовою
      лінією B0 на тій самій машині; зміни — лише логотип і форма.

- [ ] **Live-набір на реальному бекенді**: `pnpm --filter frontend test:e2e:live:build`, потім
      live-прогін (скрипти `test:e2e:live*` у `packages/frontend/package.json`) —
      `registration.spec.ts`: реєстрація email → підтвердження email → вхід.

**Перевірка:** `pnpm --filter frontend test:e2e` зелений; CSP-набір зелений локально або ручним
`gh workflow run e2e-extra.yml --ref feat/feat-352-register-form` (посилання в `progress.md`);
live `registration.spec.ts` зелений (вивід з кількістю тестів — у `progress.md`).

## B8 · Документація

Обидві локалі.

- [ ] `frontend/index.md` — одна форма реєстрації, розвилка за введеним, формат `+` у трьох
      формах, поведінка коду й повторів (коротко, з посиланням на `useRegisterPhone.ts`).
- [ ] `guide/your-project.md:50` — `logoText`: «логотип на сторінці входу».
- [ ] `packages/frontend/README.md` — якщо описує кроки реєстрації.

**Перевірка:** `pnpm docs:build && pnpm docs:verify`.

## B9 · Фінальні перевірки й `review`

- [ ] `make check` зелений.
- [ ] `pnpm --filter frontend test:e2e` зелений; кількість тестів проти базової лінії B0.
- [ ] CSP-набір, live `registration.spec.ts` (реєстрація → підтвердження email → вхід на реальному
      бекенді) і `e2e-visual` зелені.
- [ ] `pnpm docs:build && pnpm docs:verify` зелені.
- [ ] `grep -rn "RegisterEmailForm\|RegisterPhoneFlow\|registerMode === 'choice'" packages/frontend/src`
      порожній.
- [ ] Ручна перевірка (`AUTH_PHONE_ENABLED=true`, `AUTH_SMS_PROVIDER=fake`; записати в
      `progress.md`):
    - реєстрація email (strict і ні);
    - реєстрація телефоном однією формою; «Назад» з коду; зміна номера після коду → новий код;
    - пароль, відхилений бекендом після підтвердженого коду → виправлення без нового SMS.
      Звичайну 422 вручну не відтворити: фронтенд перевіряє пароль за тими самими межами, що й
      схема бекенда, і зупиняє сабміт ще до SMS. Evidence — сценарій B7 «422 на `complete`» з
      підставленою відповіддю і підрахунком запитів (лише `complete` при повторі). Якщо потрібна
      ручна перевірка — у DevTools (Network → Override content / request blocking) підмінити
      відповідь `POST …/register/phone/complete` на 422 `validation_failed` з `details.issues` для
      поля `password`, переконатися, що помилка біля поля, зняти підміну, повторити сабміт і
      побачити в Network лише `complete`, без `start` / `confirm`;
    - номер без `+` у реєстрації, логіні й відновленні;
    - повторне відкриття модалки;
    - сторінка входу: логотип одразу, без курсора.
- [ ] Evidence of Completion у `progress.md`; коміт і push гілки.
- [ ] PR реалізації в `dev`; координаційний PR `feat-352` → `review`.

## B10 · Після мерджу

- [ ] PR «Mark feat-352 done»: статус `done`, `evidence` — коміт злиття в `dev`, кількості
      тестів, CSP / `e2e-visual`; видалити `feature-state/feat-352/`.
