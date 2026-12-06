# Реєстрація без вибору «email / телефон», телефон лише з SMS-провайдером, статичний логотип (feat-351, feat-352)

**Статус:** до виконання (2026-12-06), уточнено за трьома рев'ю плану. Покроковий task list —
[`register-identifier-tasks.md`](./register-identifier-tasks.md). Номери рядків — на момент
написання, шукати за змістом.

Реалізація в двох фічах і двох PR:

- **feat-351** — можливості бекенда (Р1), `GET /auth/methods`, перехід фронтенда з
  `VITE_AUTH_PHONE_ENABLED` на відповідь бекенда, CI.
- **feat-352** (залежить від feat-351) — нова форма реєстрації (Р2) і статичний логотип (Р3).

## Проблема

1. **Зайвий крок у реєстрації.** Коли телефонна автентифікація ввімкнена, модалка
   «Create Account» відкривається на кроці вибору: «Continue with email» / «Continue with phone»
   (`packages/frontend/src/components/AuthModals.vue:163-180`, `registerMode = 'choice'`).
   Користувач робить вибір, який застосунок може зробити сам: логін і відновлення пароля вже
   приймають одне поле «Email або телефон» і розпізнають тип (`isEmail`,
   `looksLikeIdentifierPhone` з `src/utils/auth-identifiers.ts`).
2. **Телефон пропонується без SMS-провайдера.** Фронтенд вирішує, чи показувати телефон, за
   build-time прапорцем `VITE_AUTH_PHONE_ENABLED` (`src/utils/phone-auth.ts`), незалежно від
   бекенда. Бекенд має свої `AUTH_PHONE_ENABLED` і `AUTH_SMS_PROVIDER`
   (`packages/backend/src/config/auth.ts:58`, `.env.example:249-268`). `AUTH_SMS_PROVIDER` — довільний
   рядок; фабрика (`src/app/services/auth/sms-verification-provider.ts:59-62`) реалізує лише `fake`,
   все інше (зокрема помилка в назві) тихо стає `UnsupportedSmsVerificationProvider`, і відправка
   коду падає. Тобто телефон можна побачити в реєстрації, логіні, відновленні й прив'язці, а
   реєстрація, відновлення і прив'язка завершуються помилкою сервера. Старт бекенда таку
   конфігурацію не відхиляє (`src/app/start/validate-runtime-config.ts:201-252`).
3. **Анімація логотипа на сторінці входу.** Над карткою `Login.vue` текст `PRODUCT.logoText`
   («VIBE») друкується по літері з затримкою 1 с і блимаючим курсором
   (`src/views/Login.vue:33-34, 129-152, 162-164, 320-369`).

## Рішення

### Р1. Дві можливості телефону, доступність SMS — з реалізованих провайдерів (feat-351)

**Провайдери.** Реєстр імен — одне місце, з якого і вибирається провайдер, і виводиться
доступність. Щоб не створити цикл імпортів (`config/auth.ts` ← `sms-verification-provider.ts`
вже імпортує `authConfig` і читає його при ініціалізації фабрики), реєстр живе в окремому модулі
**без** залежності від `authConfig`:

```ts
// src/app/services/auth/sms-providers.ts — без імпортів конфігу
export const SMS_PROVIDER_NAMES = ['fake'] as const
export type SmsProviderName = (typeof SMS_PROVIDER_NAMES)[number]
export const isSmsProviderName = (v: string): v is SmsProviderName =>
    (SMS_PROVIDER_NAMES as readonly string[]).includes(v)

// sms-verification-provider.ts
export function createSmsVerificationProvider(name: SmsProviderName | null, fakeCode: string) { … }
export const smsVerificationProvider = createSmsVerificationProvider(authConfig.smsProviderName, authConfig.fakeSmsCode)
```

- `config/auth.ts` імпортує лише `sms-providers.ts` і обчислює `smsProviderName: SmsProviderName |
null` (`null` для `unsupported`). Фабрика отримує налаштування аргументами. Експорт
  `smsVerificationProvider` і `fakeSmsVerificationProvider` зберігає форму, тож наявні тестові
  підміни SMS-сервісу не змінюються. `sms-providers.ts` нічого не імпортує — це правило модуля,
  записане в його коментарі.
- `AUTH_SMS_PROVIDER` приймає `unsupported` або ім'я з реєстру. **Невідоме значення — помилка
  старту** в `validate-runtime-config.ts` (`AUTH_SMS_PROVIDER=<x> is not a known provider: fake,
unsupported`), а не тиха деградація. Тест на невідому назву і на регістр (`Fake`).
- `smsAvailable = authConfig.smsProviderName !== null`.
- За поточного набору провайдерів SMS доступне лише в local/test: `fake` заборонено в
  production-like середовищах (`validate-runtime-config.ts:245`). Додавання справжнього провайдера —
  новий запис у реєстрі, поза обсягом.

**Дві можливості** (обчислюються в `config/auth.ts`, жодних нових гілок у сервісах, лише заміна
прапорця в місцях, перелічених нижче):

| Можливість           | Умова                                | Що вмикає                                                                                                                                                                                                                   |
| -------------------- | ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `phonePasswordLogin` | `AUTH_PHONE_ENABLED`                 | Вхід за номером і паролем (`resolveLoginKey`, `auth-service.ts:134`). SMS не надсилається.                                                                                                                                  |
| `phoneSms`           | `AUTH_PHONE_ENABLED && smsAvailable` | Реєстрація телефоном, прив'язка телефону, відновлення пароля за SMS (`assertPhoneAuthEnabled`, `password-reset-service.ts:217, 478`), телефон як контакт відновлення MFA (`mfa/mfa-account.ts:44`, `hasRecoveryContactOf`). |

- `validate-runtime-config.ts`: перевірка OTP-ключа — за `phoneSms` (без SMS OTP не хешуються).
  `AUTH_PHONE_ENABLED=true` без провайдера — `logger.warn` («phone sign-in by password only; no
  SMS: phone registration, linking and reset are off»), старт не падає.
- Наявні акаунти лише з телефоном: без провайдера вони **входять** номером і паролем, але не можуть
  відновити пароль за SMS і не мають телефону як контакту відновлення MFA. Це свідоме рішення;
  сценарій покрито тестом (див. «Тести»).

**Ендпоінт** `GET /auth/methods` → `{ status: 'success', phoneSms: boolean, phonePasswordLogin: boolean }`.

- Окрема група маршрутів **без** `session_web` і `csrf_guard` (на відміну від групи OAuth,
  `http-routes.ts:269-271`, яка їх підключає): відповідь не залежить від сесії, cookie не
  створюється. Ліміт — явний, `rateLimit: { windowMs: 60_000, maxRequests: 60 }` (запит один на
  завантаження сторінки).
- Шари за `documentation/en/backend/adding-a-feature.md` / скілом `backend-feature`: схема відповіді в
  `shared/responses`, контракт, реєстр схем, контролер, маршрут, тест.

**Фронтенд.**

- `src/composables/useAuthMethods.ts` за зразком `useOAuthProviders.ts`: модульний кеш, один
  запит на сторінку, **fail closed** — до відповіді та при помилці обидві можливості `false`.
  Відмінності від зразка:
    - стан `status: 'idle' | 'loading' | 'ready' | 'failed'`;
    - **два різні таймаути:**
        - HTTP-запит має власний кінцевий таймаут: `signal: AbortSignal.timeout(8000)` у транспорт
          (`base-api.ts` уже приймає `signal`). Запит, що завис, переходить у `failed`, і повтори нижче
          запускаються; стан `loading` назавжди неможливий;
        - `whenSettled(1500)` — лише вікно вибору режиму поточної модалки реєстрації. Його спрацювання
          стан composable не змінює (запит триває далі, логін і наступні відкриття отримають відповідь);
    - **повтор після помилки без нового виклику composable**: при `failed` один повтор через 3 с, далі
      повтор при `focus`/`online` вікна, поки відкритий екран. `useOAuthProviders` повторює лише при
      наступному виклику, і відкритий екран лишається у fallback — тут так не робимо.
    - Запит стартує в `setup` `Login.vue` (не в `onMounted`), до спостерігача маршруту.
- `src/utils/phone-auth.ts` і `VITE_AUTH_PHONE_ENABLED` видаляються (шаблон без зворотної
  сумісності). Споживачі:
    - **Реєстрація** — телефон лише при `phoneSms` (Р2).
    - **Логін** — лейбл, плейсхолдер і валідація «Email або телефон» за `phonePasswordLogin`
      (користувач з акаунтом лише на телефоні має бачити, що номер приймається). Без
      `phonePasswordLogin` — «Email» і `auth.errorEmailInvalid` для номера. `phoneSms` у логіні
      керує лише діями з кодом (гілка SMS у «Забули пароль»).
    - **Відновлення пароля** — гілка SMS лише при `phoneSms`; при `phonePasswordLogin` без SMS номер
      отримує повідомлення «відновлення за телефоном недоступне, зверніться в підтримку» замість
      помилки сервера.
    - **Акаунт** (`account/AccountContactLinking.vue`) — блок прив'язки телефону лише при `phoneSms`.

**Поведінка під час завантаження.**

- `Login.vue` відкриває модалку з `/register` (і `/login`) через `immediate`-спостерігач маршруту
  (`src/views/Login.vue:47-80`), тобто до будь-якої відповіді. Тому модалка реєстрації, відкрита при
  `status = 'idle' | 'loading'`, спершу показує **короткий стан завантаження** (скелетон форми, без
  полів) і чекає `whenSettled(1500)`. Після відповіді — форма з телефоном або без; при помилці чи
  таймауті — форма лише email.
- Після появи форми її режим **стабільний**: пізня відповідь `/auth/methods` (після таймауту чи
  повтору) відкриту форму не перемикає, введені email, ім'я, пароль і згода лишаються. Нові
  можливості діють з наступного відкриття.
- Логін не чекає: поле одне, лейбл оновлюється при відповіді (поле `loginIdentifier` живе в
  `AuthModals`, введене не губиться); валідація читає актуальне значення в момент сабміту.

### Р2. Одна форма реєстрації, дія залежить від введеного (feat-352)

Модалку вибору прибрано. Реєстрація — **одна форма**: ідентифікатор, ім'я, пароль, підтвердження,
згода, кнопки OAuth (завжди видимі, як зараз у формі email), посилання «Вже є акаунт? Увійти».
Проміжного «Продовжити» немає.

- Поле ідентифікатора: при `phoneSms` — «Email або телефон», інакше «Email» (`type="email"`).
- Тип визначає `classifyIdentifier(value): 'email' | 'phone' | 'invalid'` в
  `src/utils/auth-identifiers.ts`. Email перевіряється першим (`a+123456@x.io` — email). Телефон —
  перевірка **форми всього рядка** (`/^\+?[\d\s()\-]{6,}$/` після `trim`), а не пошук
  телефоноподібного фрагмента: поточний `looksLikePhoneNumber` (`shared/src/patterns/index.ts:16`,
  без якорів) знаходить номер усередині довільного тексту (`abc 1234567 xyz`). Остаточна
  валідація номера лишається за бекендом (`normalizePhoneNumber`). `looksLikePhoneNumber` у shared
  не змінюється (його вживає бекенд у `resolveLoginKey`). Без `phoneSms` у реєстрації `phone`
  трактується як `invalid`.
- Кнопка реагує на введене: email / порожньо → «Створити акаунт»; телефон → «Надіслати код».
- Сабміт:
    - **email** → `registerEmail`, далі як зараз (повідомлення strict-реєстрації або вхід);
    - **телефон** → валідація всієї форми (ім'я, пароль, згода), `registerPhoneStart`, потім крок
      коду; після `registerPhoneConfirm` фронтенд одразу викликає `registerPhoneComplete` зі
      збереженими ім'ям і паролем — окремого кроку «ім'я і пароль» немає.
    - **invalid** → `auth.errorIdentifierInvalid` / `auth.errorEmailInvalid` під полем.
- «Назад» з кроку коду повертає на форму, введене збережене. Закриття / повторне відкриття
  модалки скидає все.

**Confirm → complete: частковий успіх.** Бекенд відхиляє повторний `confirm` уже підтвердженого
challenge (`auth-service.ts:560`), а успішний `complete` створює акаунт, відкриває сесію і гасить
challenge (`finalizeRegistration`, `challengeIdToInvalidate`, `auth-service.ts:633-646`). Номер
акаунта `complete` бере з `challenge.phone`, а не з запиту. Тому крок коду — машина станів, а не
«будь-яка помилка → на форму».

**Збережене підтвердження** — `{ challengeId, phone, expiresAt, resendAvailableAt }`, де `phone` —
номер, на який надіслано код (нормалізований так само, як для порівняння: без пробілів, дужок,
дефісів). Воно дійсне, поки `expiresAt` не минув **і** ідентифікатор у формі збігається з `phone`.
Зміна ідентифікатора у формі скидає підтвердження (наступний сабміт — новий `registerPhoneStart`).
Зміна імені, пароля чи згоди для того самого номера підтвердження не скидає: сабміт викликає лише
`complete`.

**Відповіді API, на які спирається таблиця:**

- 422 `validation_failed` з `details.issues` — помилка схеми полів `complete` (ім'я, пароль)
  (`src/app/validate/errors/validation-error.ts`);
- 409 `Phone already exist` — номер уже зайнятий;
- 400 «challenge must be confirmed before completing registration» — challenge прострочено,
  погашено **або** ще не підтверджено; **не доводить**, що акаунт існує;
- 400 «must be completed from the same session» — сесія змінилась.

**Перевірка сесії** — `GET /main/init` (`shared/src/responses/main-controller.ts`: анонімна сесія без
`user`, активна — з `user.phone`). Результат:

- `own` — є `user` і `user.phone` збігається з номером спроби → реєстрація завершена;
- `anonymous` — `user` немає;
- `other` — є `user` з іншим номером (наприклад, вхід в інший акаунт в іншій вкладці) → **не**
  вважати реєстрацію успішною;
- `unknown` — сама перевірка завершилась помилкою.

| Стан        | Подія                                                           | Дія                                                                                                                                                                                                                                                                                                                               |
| ----------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `code`      | `confirm` успішний                                              | → `confirmed`; підтвердження зберігається; одразу `complete`.                                                                                                                                                                                                                                                                     |
| `code`      | `confirm` — невірний код / 429                                  | Лишаємось на `code`, помилка під полем.                                                                                                                                                                                                                                                                                           |
| `code`      | `confirm` — **втрачена відповідь** (мережа / 5xx / таймаут)     | Бекенд міг уже прийняти код, а повторний `confirm` відхилить. Показати «Не вдалося перевірити код» і кнопку «Надіслати новий код», активну після `resendAvailableAt` (новий `registerPhoneStart`, без зміни API). Повторне введення того самого коду дозволене; якщо бекенд відхилить його як уже підтверджений — та сама кнопка. |
| `confirmed` | `complete` — 422 `validation_failed`                            | → форма з помилками біля полів з `details.issues`; підтвердження зберігається; виправлення імені / пароля → лише `complete`.                                                                                                                                                                                                      |
| `confirmed` | `complete` — 409                                                | Перевірка сесії: `own` → `completeSignIn`; інакше → модалка входу з підставленим номером і «Акаунт з цим номером уже існує, увійдіть».                                                                                                                                                                                            |
| `confirmed` | `complete` — 400 «challenge must be confirmed» / «same session» | Перевірка сесії: `own` → `completeSignIn`; інакше підтвердження скидається, повідомлення «Підтвердження номера застаріло», повтор перевірки номера (новий `registerPhoneStart`). Пропозиції увійти немає.                                                                                                                         |
| `confirmed` | `complete` — невизначений результат (мережа / 5xx / таймаут)    | Перевірка сесії: `own` → `completeSignIn`; `anonymous` → кнопка «Повторити» викликає лише `complete`; `other` → повідомлення «У цьому браузері виконано вхід в інший акаунт», дій з реєстрацією немає; `unknown` → результат невизначений, кнопка «Перевірити ще раз» повторює перевірку сесії (не `complete`).                   |
| `confirmed` | `expiresAt` минув або ідентифікатор змінено                     | Підтвердження забувається; сабміт форми знову починає з `registerPhoneStart`.                                                                                                                                                                                                                                                     |

Перевірка сесії при відповіді 401 від `/main/init` трактує її як `anonymous` (транспорт уже
обробляє 401), а не як `unknown`.

**Застарілі відповіді й запити.** Epoch (`registerEpoch`) збільшується при відкритті, закритті
модалки **і при виході з кроку коду** («Назад» без закриття). Обробники
(`registerPhoneStart`, `registerPhoneConfirm`, `registerPhoneComplete`, `registerEmail`) запам'ятовують
epoch на старті; якщо він змінився — відповідь ігнорується **і наступний запит ланцюжка не
запускається** (напр. `complete` після `confirm`, коли користувач уже натиснув «Назад»). Відповідь
`registerPhoneStart` після закриття й повторного відкриття не переводить нову модалку на крок коду.
Збережений підтверджений challenge при «Назад» не скидається (його скидає лише закриття модалки або
`expiresAt`).

**Формат номера — однаковий у трьох формах.** Зараз реєстрація приймає `defaultCountry`, а вхід і
відновлення — ні (`ForgotPasswordFlow.vue:74`, логін передає лише `identifier`): номер без `+`,
зареєстрований з країною, потім не знаходиться при вході. Рішення: **у реєстрації, вході й
відновленні пароля номер вводиться лише в міжнародному форматі з `+`**:

- `classifyIdentifier` повертає `phone` для рядка-номера; окрема перевірка
  `isInternationalPhone(value)` (`^\+`) у всіх трьох формах;
- номер без `+` → під полем підказка `auth.phoneInternationalHint` («Введіть номер у міжнародному
  форматі, з + і кодом країни, наприклад +380…»), запит не відправляється;
- поле країни з реєстрації прибирається; плейсхолдер поля в усіх трьох формах — з прикладом `+…`.

Бекенд `defaultCountry` у контрактах не змінює (поза обсягом).

Компоненти: `RegisterForm.vue` (новий, замість `RegisterEmailForm.vue`, поле ідентифікатора і
спільні поля) і `RegisterPhoneCode.vue` (крок коду, замість `RegisterPhoneFlow.vue`). Стан форми
живе в `AuthModals.vue` або в `RegisterForm` поверх `v-if`/`v-show`, щоб повернення з кроку коду
не втрачало введене.

### Р3. Логотип без анімації (feat-352)

`Login.vue` рендерить `PRODUCT.logoText` одразу, статично: прибрати `typingComplete`,
`typeWriter`/`setTimeout`, гілку `prefers-reduced-motion` для логотипа, `<span class="cursor">`,
стилі `.cursor`, `.typing-complete .cursor`, `@keyframes blink`, `@keyframes fadeOut` і відповідний
`@media (prefers-reduced-motion)`. Сам логотип лишається. `checkAndShowModal()` і обробка
OAuth-помилок в `onMounted` не чіпаються.

## Зміни по файлах

### feat-351

| Файл                                                                                                                                                                                                                                                                                               | Зміна                                                                                                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/backend/src/app/services/auth/sms-providers.ts` (новий)                                                                                                                                                                                                                                  | Реєстр імен без імпортів.                                                                                                                                                                     |
| `packages/backend/src/app/services/auth/sms-verification-provider.ts`                                                                                                                                                                                                                              | `createSmsVerificationProvider(name, fakeCode)`; експорти зберігають форму.                                                                                                                   |
| `packages/backend/src/config/auth.ts`                                                                                                                                                                                                                                                              | `phonePasswordLogin`, `phoneSms` замість `phoneAuthEnabled`.                                                                                                                                  |
| `packages/backend/src/app/start/validate-runtime-config.ts`                                                                                                                                                                                                                                        | Невідомий провайдер — помилка; OTP-ключ за `phoneSms`; попередження без провайдера.                                                                                                           |
| `auth-service.ts`, `password-reset-service.ts`, `mfa/mfa-account.ts`                                                                                                                                                                                                                               | Заміна прапорця за таблицею Р1.                                                                                                                                                               |
| `packages/shared/src/responses/…`, `packages/shared/src/contracts/…`                                                                                                                                                                                                                               | `AuthMethodsResponse`, контракт `GET /auth/methods`, реєстр схем.                                                                                                                             |
| `packages/backend/src/app/controllers/…`, `src/app/routes/http-routes.ts`                                                                                                                                                                                                                          | Контролер; окрема група без `session_web`/`csrf_guard`, явний `rateLimit`.                                                                                                                    |
| `packages/backend/.env.example`                                                                                                                                                                                                                                                                    | Коментарі до `AUTH_PHONE_ENABLED` і `AUTH_SMS_PROVIDER` (дві можливості, невідома назва — помилка).                                                                                           |
| `packages/frontend/src/composables/useAuthMethods.ts` (новий), `src/utils/api*`                                                                                                                                                                                                                    | Р1.                                                                                                                                                                                           |
| `packages/frontend/src/utils/phone-auth.ts`, `src/env.d.ts:47`                                                                                                                                                                                                                                     | Видалити.                                                                                                                                                                                     |
| `LoginForm.vue`, `ForgotPasswordFlow.vue`, `AuthModals.vue`, `account/AccountContactLinking.vue`                                                                                                                                                                                                   | `useAuthMethods` за Р1. У `AuthModals` поки лишається крок вибору, але лише при `phoneSms`, режим фіксується при відкритті.                                                                   |
| `src/views/Login.vue`                                                                                                                                                                                                                                                                              | Старт запиту `useAuthMethods` у `setup`, до спостерігача маршруту.                                                                                                                            |
| `AuthModals.vue`                                                                                                                                                                                                                                                                                   | Стан завантаження модалки реєстрації, `whenSettled(1500)`.                                                                                                                                    |
| `Dockerfile:54,65`                                                                                                                                                                                                                                                                                 | Прибрати `VITE_AUTH_PHONE_ENABLED`.                                                                                                                                                           |
| `packages/frontend/package.json:17,20`                                                                                                                                                                                                                                                             | Прибрати `VITE_AUTH_PHONE_ENABLED=false` зі скриптів `test:e2e:live:build*`; live-бекенд без провайдера сам вимикає SMS.                                                                      |
| `packages/frontend/README.md:87`                                                                                                                                                                                                                                                                   | Прибрати опис `VITE_AUTH_PHONE_ENABLED`, описати `GET /auth/methods`.                                                                                                                         |
| Unit-фікстури SMS (`auth-phone-foundation.spec.ts`, `auth-service.contract.spec.ts`, `auth-service.throttle-contract.spec.ts`, `password-reset-service.spec.ts`, `password-reset-service.contract.spec.ts`, `password-reset-service.throttle-contract.spec.ts`, `validate-runtime-config.spec.ts`) | Де задано лише `AUTH_PHONE_ENABLED=true` — додати `AUTH_SMS_PROVIDER=fake`, `AUTH_SMS_PROVIDER_ALLOW_FAKE=true`, `AUTH_FAKE_SMS_CODE`; інакше `phoneSms` буде `false` і SMS-сценарії впадуть. |
| `packages/frontend/playwright.config.ts:191`                                                                                                                                                                                                                                                       | Прибрати `VITE_AUTH_PHONE_ENABLED`.                                                                                                                                                           |
| `.github/workflows/e2e-extra.yml:107`                                                                                                                                                                                                                                                              | Прибрати `VITE_AUTH_PHONE_ENABLED`; для `phone-auth: true` — `AUTH_SMS_PROVIDER=fake`, `AUTH_SMS_PROVIDER_ALLOW_FAKE=true`, `AUTH_FAKE_SMS_CODE`.                                             |

### feat-352

| Файл                                                                            | Зміна                                                                                                                                                                                                 |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/utils/auth-identifiers.ts`                                                 | `classifyIdentifier()` (форма всього рядка), `isInternationalPhone()`; `LoginForm.vue`, `ForgotPasswordFlow.vue` переходять на них, з підказкою про `+`.                                              |
| `src/components/auth/RegisterForm.vue` (новий), `RegisterPhoneCode.vue` (новий) | Р2. Видалити `RegisterEmailForm.vue`, `RegisterPhoneFlow.vue`.                                                                                                                                        |
| `src/composables/useRegisterPhone.ts` (новий)                                   | Машина станів confirm → complete, збережений challenge, перевірка сесії при невизначеному результаті.                                                                                                 |
| `src/components/AuthModals.vue`                                                 | Прибрати режим `choice`; `RegisterMode = 'form' \| 'code'`; epoch при відкритті, закритті й «Назад»; перехід у вхід з підставленим номером.                                                           |
| `src/locales/{en,uk,pl}.ts`                                                     | Видалити `registerChoiceDescription`, `continueWithEmail`, `continueWithPhone`, `phoneCountryOptional` (якщо більше не вживається). Додати `auth.emailOrPhone` (якщо немає), підказку про формат `+`. |
| `src/assets/auth-forms.css`                                                     | Видалити `.auth-choice-grid`.                                                                                                                                                                         |
| `src/views/Login.vue`                                                           | Р3.                                                                                                                                                                                                   |

### Документація (обидві локалі, `documentation/` і `documentation/en/`)

| Сторінка                                                                                          | Фіча      | Зміна                                                                                                    |
| ------------------------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------- |
| `backend/auth.md`                                                                                 | 351       | `GET /auth/methods`; дві можливості телефону; доля телефонних акаунтів без провайдера.                   |
| `backend/configuration.md`                                                                        | 351       | `AUTH_PHONE_ENABLED`, `AUTH_SMS_PROVIDER` (реєстр, невідома назва — помилка старту).                     |
| `backend/mfa.md`                                                                                  | 351       | Телефон як контакт відновлення — лише з SMS.                                                             |
| `frontend/index.md`                                                                               | 351 / 352 | Прибрати `VITE_AUTH_PHONE_ENABLED`, описати `useAuthMethods`; у 352 — одна форма реєстрації, формат `+`. |
| `guide/getting-started.md`, `backend/deployment.md`, `backend/testing.md`, `reference/scripts.md` | 351       | Прибрати `VITE_AUTH_PHONE_ENABLED`; локальний телефон — `AUTH_SMS_PROVIDER=fake`.                        |
| `guide/your-project.md:50`                                                                        | 352       | `logoText`: «логотип на сторінці входу».                                                                 |

## Тести

### feat-351

**Бекенд (Vitest, `make test-pg`):**

- Конфіг: `AUTH_PHONE_ENABLED` × провайдер (`unsupported`, `fake`) → `phonePasswordLogin` /
  `phoneSms`; невідома назва (`twilo`, `Fake`) → помилка старту.
- `validate-runtime-config.spec.ts:40, 51, 63` — тести OTP-ключа вмикають телефон без явного
  провайдера: задати `AUTH_SMS_PROVIDER=fake` (+ `ALLOW_FAKE`, код), інакше OTP-перевірка за
  `phoneSms` їх не зачепить. Новий тест: телефон без провайдера не вимагає OTP-ключа і пише
  попередження.
- `GET /auth/methods`: відповідь у всіх комбінаціях; запит **без cookie і без CSRF-токена** —
  200 і жодного `Set-Cookie`; ліміт запитів (`route-contracts.spec.ts`, `route-access.spec.ts`).
- Наявний акаунт лише з телефоном, `AUTH_PHONE_ENABLED=true`, провайдер `unsupported`: вхід номером
  і паролем успішний; старт відновлення за SMS — відмова; `hasRecoveryContactOf` — `false`.
- PG-тести, що ставлять `authConfig.phoneAuthEnabled = true` напряму, переходять на
  `phoneSms`/`phonePasswordLogin`.

- Фабрика SMS: `createSmsVerificationProvider(null, …)` — unsupported; `('fake', code)` — fake;
  наявні підміни `smsVerificationProvider` у тестах працюють без змін.

**Фронтенд:**

- `useAuthMethods`: успіх, помилка → обидві `false`; **повтор після помилки без нового виклику
  composable** (таймер, `focus`/`online`) оновлює вже відкритий екран; один запит на кількох
  споживачів; `whenSettled` — відповідь, помилка, таймаут вікна (стан лишається `loading`, пізня
  відповідь доходить до логіну); **запит, що не відповів зовсім** — через HTTP-таймаут `failed`,
  потім успішний повтор переводить у `ready` і оновлює відкритий логін.
- `LoginForm`: лейбл і валідація «Email або телефон» за `phonePasswordLogin`; комбінація
  `phonePasswordLogin: true, phoneSms: false` — номер приймається, у «Забули пароль» гілки SMS
  немає. `ForgotPasswordFlow`, `AccountContactLinking` — три комбінації можливостей.
- `AuthModals.spec.ts`: модалка реєстрації при `loading` показує стан завантаження, після відповіді
  — форму з телефоном; таймаут/помилка → форма email; **відповідь `/auth/methods` після початку
  введення** — форма не перемикається, введене на місці; при наступному відкритті діє нове значення.
- E2E mock: `e2e/mock/support.ts` віддає `GET /auth/methods` (дефолт обидві `true`, тест може
  перевизначити й затримати). Сценарії: **прямий перехід на `/register` із затриманою відповіддю
  `phoneSms: true`** — спершу завантаження, потім форма з телефоном; «без SMS» — реєстрація лише
  email; `phonePasswordLogin: true, phoneSms: false` — логін «Email або телефон».

### feat-352

- `classifyIdentifier`: email; телефон з `+`; без `+`; з пробілами/дужками/дефісами;
  `a+123456@x.io` → email; **номер усередині тексту (`abc 1234567 xyz`) → `invalid`**; порожнє;
  сміття. `isInternationalPhone`: з `+` / без.
- Формат у трьох формах (реєстрація, логін, відновлення): номер без `+` → підказка
  `auth.phoneInternationalHint`, запиту немає.
- `useRegisterPhone` / `AuthModals.spec.ts`, за рядками таблиці confirm → complete:
    - `confirm` успішний → одразу `complete` → вхід;
    - невірний код → лишаємось на кроці коду;
    - `confirm` втрачена відповідь → «Надіслати новий код» неактивна до `resendAvailableAt`, потім
      викликає `registerPhoneStart`;
    - `complete` 422 `validation_failed` → помилки біля полів з `details.issues`; виправлення пароля
      → повторний сабміт викликає лише `complete` (`registerPhoneStart` і `confirm` не викликаються);
    - **зміна номера після підтвердження** → сабміт викликає `registerPhoneStart` для нового номера,
      `complete` зі старим challenge не викликається;
    - `complete` 409, сесія `anonymous` → модалка входу з підставленим номером;
    - `complete` 400 «challenge must be confirmed», сесія `anonymous` → «підтвердження застаріло»,
      новий `registerPhoneStart`, пропозиції увійти немає;
    - `complete` мережева помилка: `/main/init` з `user.phone` = номер → вхід; анонімна → «Повторити»
      викликає лише `complete`; **інший `user.phone`** → реєстрація не вважається успішною;
      `/main/init` впав → «Перевірити ще раз» повторює лише `/main/init`;
    - `expiresAt` минув → сабміт починає з `registerPhoneStart`.
- Epoch: **«Назад» під час `confirm`** (без закриття модалки) — відповідь `confirm` ігнорується,
  `complete` не запускається; **відповідь `registerPhoneStart` після закриття й повторного
  відкриття** не переводить нову модалку на крок коду; повторне відкриття скидає все.
- Форма email → `registerEmail` (strict і ні).
- E2E (`pnpm --filter frontend test:e2e`): `e2e/mock/register.spec.ts` (рядки 14, 49, 66, 241,
  416), `support.ts:207`, `e2e/mobile-layout.spec.ts:46`, `e2e/mock/auth-contrast.spec.ts:38-39`,
  `e2e/mock/auth-look.spec.ts:108, 135`, `e2e/mock/modal-scroll-lock.spec.ts:117`,
  `e2e/mock/modal-state.spec.ts:70-123`.
- **CSP e2e** `e2e-csp/csp.spec.ts:99` натискає кнопку вибору `/email/i` — прибрати клік, поля ті
  самі (`#register-email` → id нового поля). Прогнати (`e2e-extra.yml` або локально).
- Р3: перший рендер `Login.vue` (unit) містить повний `PRODUCT.logoText` і не містить `.cursor`;
  `auth-look.spec.ts:144-155` (feat-306) замінюється на ту саму перевірку або видаляється.
- Візуальні знімки сторінки входу / модалки реєстрації (якщо є) — перезняти.

## Definition of Done (кожна фіча)

- `make check` чистий.
- feat-351: `make test-pg` з кількістю виконаних і пропущених тестів; ручний запуск
  `gh workflow run e2e-extra.yml --ref <branch>` для `phone-auth: true` і `false`, посилання в
  `progress.md`.
- `pnpm --filter frontend test:e2e` зелений; feat-352 — також CSP-набір.
- `pnpm docs:build && pnpm docs:verify`.
- Ручна перевірка golden path:
    - feat-351: `AUTH_PHONE_ENABLED=true` + `fake` — телефон скрізь, прямий перехід на `/register`
      показує форму з телефоном; `true` + `unsupported` — попередження в лозі, телефону немає в
      реєстрації, відновленні й акаунті, логін «Email або телефон» і телефонний акаунт входить
      номером; `AUTH_SMS_PROVIDER=twilo` — бекенд не стартує з зрозумілою помилкою.
    - feat-352: реєстрація email (strict і ні) і телефоном однією формою, «Назад» з коду, номер
      без `+` у трьох формах, помилка пароля після підтвердженого коду (повтор без нового SMS),
      повторне відкриття; сторінка входу без анімації логотипа.

## Поза обсягом

- Справжній SMS-провайдер (лише реєстр, у який його можна додати).
- `defaultCountry` у контрактах входу / відновлення.
- Логотип як елемент лишається; якщо треба прибрати сам напис «VIBE» — окрема зміна Р3.

## Процес

- Записи `feat-351` і `feat-352` (залежність від 351) у `feature_list.json` на `dev` окремим PR разом
  із цим планом.
- Після мержу — гілка feat-351 від `origin/dev`, `feature-state/feat-351/progress.md`, `./init.sh`.
