---
sidebar:
    group: backend
    order: 190
---

# Вхід через соцмережі

Користувач може увійти через акаунт у соцмережі замість пароля. Бекенд підтримує чотири провайдери: **Google**, **Facebook**, **GitHub** і **GitLab**. Протокол OAuth 2.0 реалізує бібліотека [`arctic`](https://arcticjs.dev/). Код: [`config/oauth.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/oauth.ts), [`oauth-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-service.ts), [`oauth-controller.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-controller.ts).

::: info Модуль
OAuth — [модуль](/backend/modules) `oauth` ([`modules/oauth/module.json`](https://github.com/Blazheiko/vibe-template/blob/main/modules/oauth/module.json)): проєкт із `PROFILE=full` його має, із `PROFILE=base` — ні, а [`pnpm template:add oauth`](/guide/template-add) додає його пізніше. Його таблиці (`oauth_accounts`, `oauth_link_verifications`) — у [`database/modules/oauth.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/modules/oauth.ts), їх створює міграція модуля. Те, що він додає до бази, іде через [порти](/backend/architecture#модулі-app-modules) (`app/modules/oauth/ports.ts`): його прив'язки — способи входу в акаунт (їх рахує видалення фактора чи прив'язки, їх перелічує лист про скидання пароля), claim непідтвердженого акаунта видаляє їх разом із pending-прив'язками, а другий крок MFA записує прив'язку, яку вирішив вхід. Без модуля: немає кнопок провайдерів, маршрутів `/auth/oauth/*` і `/auth/sign-in-methods`, розділу «Способи входу» на сторінці акаунта.
:::

::: info Кнопки у фронтенді
Фронтенд показує кнопки **лише налаштованих** провайдерів: компонент [`SocialAuthButtons.vue`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/components/SocialAuthButtons.vue) один раз завантажує список з `GET /api/auth/oauth/providers`. Якщо жоден провайдер не налаштовано, блоку «або увійдіть через» немає зовсім.
:::

## Як це працює

Маршрути оголошено в [`features/oauth/routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/routes.ts), у двох групах з префіксом `auth/oauth`: публічній і `authenticatedGroup` для `POST /api/auth/oauth/email/resend`. Обидві мають middleware `session_web` і `csrf_guard` (на `GET` CSRF не перевіряється, тож редиректи від провайдера проходять) і rate limit 20 запитів на хвилину з IP на кожен маршрут.

| Маршрут                                  | Що робить                                                                                                                                                                                                                                |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/auth/oauth/providers`          | список налаштованих провайдерів: `{ status: 'ok', providers: ['google', …] }`; без входу                                                                                                                                                 |
| `GET /api/auth/oauth/:provider/redirect` | генерує `state` і PKCE-`codeVerifier` (Google, GitHub, GitLab; Facebook PKCE не має), кладе їх у сесію разом з назвою провайдера, `302` на сторінку провайдера; навігацію з іншого сайту (`Sec-Fetch-Site: cross-site`) відхиляє з `403` |
| `GET /api/auth/oauth/:provider/callback` | сюди провайдер повертає користувача з `code` і `state`; бекенд логінить і робить `302` на фронтенд                                                                                                                                       |

```mermaid
sequenceDiagram
    participant B as Браузер
    participant API as Бекенд
    participant P as Провайдер (Google…)
    B->>API: GET /api/auth/oauth/google/redirect
    API->>API: state, codeVerifier → сесія
    API-->>B: 302 → accounts.google.com?...&state=...
    B->>P: користувач дозволяє доступ
    P-->>B: 302 → /api/auth/oauth/google/callback?code=...&state=...
    B->>API: GET callback (з cookie сесії)
    API->>API: звірити state з сесією
    API->>P: обміняти code на access token
    API->>P: отримати профіль (id, email, ім'я, аватар)
    API->>API: знайти або створити користувача, auth.login()
    API-->>B: 302 → OAUTH_FRONTEND_SUCCESS_URL
```

Спершу контролер порівнює `state` з query зі збереженим за сталий час (`safeEqual`, feat-123). Розбіжність — редірект `OAuth state mismatch` **без** споживання: навігація, яку інший сайт робить на callback із вигаданим `state` (SameSite=Lax надсилає cookie на навігацію), не зриває вхід, що вже триває. Лише тоді, перш ніж щось зробити від імені callback, контролер звіряє провайдера з URL з `oauthProvider`, збереженим разом зі `state` (feat-200: `state`, виданий для одного провайдера, не приймається на callback іншого; розбіжність — той самий `OAuth state mismatch` без споживання), і **споживає** `oauthState`, `oauthCodeVerifier` та `oauthProvider` однією атомарною операцією `consumeSessionData` ([`redis-session-storage.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/session/redis-session-storage.ts), feat-119/120). Вона видаляє їх лише тоді, коли в збереженому записі досі лежить **той самий** `state`, який прочитав цей запит (compare-and-set; після конфлікту перевірка повторюється на свіжому записі). Можливі три результати:

- **сесії немає** (logout в іншій вкладці після читання) → редірект на помилку `session_revoked`, `handleCallback` не викликається: ні акаунтів, ні листів, ні нової сесії;
- **`state` уже інший**: той самий `state` спожив інший callback (подвійний запит), або новий OAuth-старт записав свій → редірект на помилку `OAuth state was already used or replaced`; новий `state` лишається на місці;
- **спожито** → далі йде лише цей callback.

Якщо Redis не відповів, це теж редірект на помилку без входу. Вужче вікно лишається: logout, що прийшов уже після споживання `state`, але до входу, не скасовує вхід, який користувач щойно завершив у провайдера.

Що відбувається в callback ([`oauthService.handleCallback`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-service.ts)):

1. **Перевірка `state`.** Значення з query порівнюється з тим, що збережено в сесії на кроці redirect, за сталий час ([`safeEqual`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/helpers/safe-equal.ts)). Розбіжність — `OAuth state mismatch`: так відсікається підроблений callback (CSRF на вході). `oauthState` і `oauthCodeVerifier` на цей момент уже спожито (див. вище).
2. **Обмін `code` на токени** через `arctic` і запит профілю до API провайдера. Обмін `code` і запит профілю обмежено 10 с (`OAUTH_PROVIDER_TIMEOUT_MS`, feat-125, feat-130; `arctic` надсилає обмін власним `fetch` без signal, тож дедлайн накладається ззовні: callback перестає чекати, а сам запит завершується таймаутом undici): провайдер, що завис, завершує вхід помилкою, а не тримає callback (і браузер) до таймауту HTTP-клієнта, близько 300 с. Токен доступу використовується **один раз**, для цього запиту, і далі не зберігається (див. [нижче](#що-зберігається)). Facebook отримує токен у заголовку `Authorization: Bearer`, а не в query-рядку: у URL він потрапляє в логи проксі й CDN та в `Referer`. Відповідь API профілю з кодом поза `2xx` (прострочений токен, rate limit, збій) — це помилка, а не профіль: `fetchJson` кидає виняток, і вхід завершується `Failed to exchange authorization code` (feat-108). Список адрес GitHub, що не є масивом, читається як «немає підтвердженої адреси».
3. **Ідентифікатор обов'язковий.** Порожній або нерядковий/нечисловий `id` профілю відхиляється до будь-якого пошуку (`Could not retrieve account id from provider`, feat-108): акаунт шукається за `(provider, provider_user_id)`, і порожній `id` став би одним спільним акаунтом для всіх, чий профіль провайдер не віддав.
4. **Email обов'язковий.** Якщо провайдер не віддав email, вхід не відбувається (`Could not retrieve email from provider`). Email приводиться до нижнього регістру. Разом з email бекенд визначає, чи провайдер є **власником поштової скриньки** (`emailTrust`, див. [нижче](#довіра-до-адреси)).
5. **Пошук користувача** (див. таблицю в [Прив'язка за email](#прив-язка-за-email)):
    - є запис у `oauth_accounts` з цим провайдером і id користувача в провайдера → вхід. Прив'язка й `session_token` читаються **повторно під блокуванням рядка користувача** (`FOR UPDATE`): якщо claim щойно видалив прив'язку, вхід відхиляється з причиною `oauth_link_revoked`;
    - інакше є користувач з таким email → прив'язка (Google-власник скриньки) або лист із посиланням підтвердження (усі інші);
    - інакше створюється новий користувач без пароля (`password: null`) з ім'ям і аватаром із профілю. Користувач і його перша прив'язка створюються **однією транзакцією**: якщо паралельний callback тієї ж ідентичності закомітився першим, унікальна пара `provider` + `provider_user_id` відкочує цю транзакцію разом із користувачем, і рішення ухвалюється ще раз — уже за прив'язкою переможця (вхід у той самий акаунт). Зайвого користувача не лишається.
6. **Вхід.** Викликається `auth.login(...)` — та сама функція, що й при вході за паролем (див. [Автентифікація](/backend/auth#вхід-і-вихід-у-коді)): нова сесія, нова cookie. Користувач отримує push «новий вхід».
7. **Редирект на фронтенд**, завжди зі статусом `302`: успіх — `OAUTH_FRONTEND_SUCCESS_URL` (`/?oauth=success`); прив'язка чекає підтвердження листом — `OAUTH_FRONTEND_LINK_PENDING_URL` (`/?oauth=link_pending`, вхід **не** відбувся); акаунт має другий фактор — `OAUTH_FRONTEND_MFA_URL` (`/login?mfa=required`) з доданим `methods=` (наприклад, `webauthn,totp,recovery_code`), і сесію створить лише [другий крок](/backend/mfa#другии-крок-входу) (`secondStepUrl` в [`oauth-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-service.ts)); помилка — `OAUTH_FRONTEND_ERROR_URL` (`/?error=oauth_failed`). До URL помилки додається `reason=` для `oauth_link_revoked`, `email_changed`, `oauth_already_linked` і `too_many_attempts`, решта помилок — загальне повідомлення.

**Куди потрапляє користувач після входу.** Guard роутера відправляє анонімного відвідувача захищеної сторінки на `/login?redirect=<шлях>`. Після входу через форму фронтенд переходить на цей шлях ([`useCompleteSignIn.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/composables/useCompleteSignIn.ts)), а не на `/account`. OAuth-вхід залишає застосунок і повертається на `/?oauth=success`, тому при кліку на кнопку провайдера шлях кладеться в `sessionStorage` вкладки ([`post-sign-in-target.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/post-sign-in-target.ts)) і після повернення забирається звідти один раз. В обох випадках приймається лише шлях усередині застосунку ([`safe-redirect.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/safe-redirect.ts): починається з одного `/`, без `\` і керівних символів); збережене значення перевіряється ще раз при читанні й дійсне 10 хвилин. Без `redirect` і збереженої цілі вхід веде на Dashboard (`/dashboard`). Ціль після повернення на `/?oauth=success` визначає лише ініціалізація застосунку ([`resolveSignedInTarget`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/navigation-target.ts)): безпечний `redirect`, потім збережена ціль, потім `/dashboard`; сторінка входу тільки чистить query. Підтвердження прив'язки за листом завершує вхід так само: збережена ціль або `/dashboard`. Сесія відновлення завжди відкриває `/account`.

## Що зберігається

Таблиця `oauth_accounts` тримає `provider`, `provider_user_id`, `provider_email`, `provider_name`, `provider_avatar` і час створення/зміни. Пара `provider` + `provider_user_id` унікальна. Імʼя нового акаунта (`users.name`, 100 символів) — це імʼя з профілю провайдера, обрізане до довжини колонки; у `oauth_accounts.provider_name` воно обрізається до 255 символів (feat-200). Картинка профілю зберігається лише як `https://`-URL не довший за 500 символів; усе інше (задовга адреса, `http://`, відносний шлях) стає `null`: раніше задовге значення зривало INSERT, а з ним кожен вхід цієї людини. Якщо `users.avatar` містить URL картинки провайдера, а не ключ сховища, заміна чи видалення аватара не робить запиту до сховища для цього значення. **Токени провайдера (`access_token`, `refresh_token`) не зберігаються**: жоден код їх не читав, а токен у відкритому вигляді в БД — це ризик без користі (витік бекапу чи дампу віддає доступ до акаунтів у провайдерів). Колонок немає: міграція модуля їх не створює (історичну міграцію `drop_oauth_tokens`, яка їх видаляла, прибрано з ланцюжка у feat-406, доповнення ADR 0008).

Якщо вам потрібен доступ до API провайдера від імені користувача (офлайн), токени треба зберігати **зашифрованими** ключем, окремим від `APP_KEY`, і лише тоді, коли для цього є код, що їх читає.

### Що потрапляє в логи

Email і ім'я з профілю — персональні дані. Журнал OAuth-входу містить провайдера і **замаскований** email (`u***r@e*****e.com`, `maskEmailForLogs`), без імені, без id у провайдера і без токенів. Перехід до провайдера (`GET /auth/oauth/:provider/redirect`) логує лише назву провайдера: URL авторизації містить одноразовий `state` і PKCE challenge, тому в лог не потрапляє.

## Прив'язка за email

Захист від pre-hijacking акаунта ([план](https://github.com/Blazheiko/vibe-template/blob/history-2026-12/docs/plan/archive/oauth-pre-hijack-plan.md)): атакуючий заздалегідь створює акаунт з адресою жертви (паролем, через Facebook, з прив'язаним телефоном) і чекає, поки жертва увійде через OAuth. Тому прив'язка за email і саме значення `users.email` спираються лише на **доказ володіння скринькою**.

### Довіра до адреси

| Провайдер | `emailTrust`                                                                                                                                                                                                                                                                                  |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google    | `authoritative` лише для `@gmail.com` / `@googlemail.com` з `verified_email: true` або для Google Workspace (`hd` дорівнює домену адреси) з `verified_email: true` ([документація Google](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)); інакше `unverified` |
| GitHub    | `unverified`; адреса береться з `/user/emails` (основна й підтверджена) лише як адреса для листа                                                                                                                                                                                              |
| GitLab    | `unverified`; адреса лише з OpenID Connect `/oauth/userinfo` і лише з `email_verified: true`; без цього адреси немає, і вхід завершується помилкою «Could not retrieve email from provider» (feat-200: раніше бралася адреса з `/api/v4/user`, не позначена як підтверджена)                  |
| Facebook  | `unverified`: Graph API не має ознаки «email підтверджено»                                                                                                                                                                                                                                    |

### Що відбувається

| Ситуація                                         | Google `authoritative`                           | Решта (`unverified`)                                                                                                                                                                          |
| ------------------------------------------------ | ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Є користувач з цим email, адреса підтверджена    | прив'язка й вхід                                 | **без входу**: лист «прив'язати провайдера» на адресу акаунта, редирект на `link_pending`                                                                                                     |
| Є користувач з цим email, адреса не підтверджена | **claim** (див. нижче), прив'язка й вхід         | так само лист; підтвердження виконує claim                                                                                                                                                    |
| Користувача немає                                | новий користувач з `email` і `email_verified_at` | новий користувач з **`email = null`**; адреса лишається в `oauth_accounts.provider_email`, на неї йде лист підтвердження першої адреси (`email_link_verifications`); вхід відбувається одразу |

- **Лист «прив'язати провайдера»** (`oauth_link_verifications`, TTL 30 хв) працює лише в браузерній сесії, з якої почався вхід: у токені зберігається хеш id сесії, і підтвердження порівнює його з хешем поточної сесії за сталий час ([`safeEqual`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/helpers/safe-equal.ts)). Посилання веде на фронтенд `/oauth/link/confirm?token=…`, а той викликає `POST /api/auth/oauth/link/confirm` з `{ token }`. Відкрите в іншому браузері — `403 oauth_link_wrong_session`, токен лишається придатним. Якщо адреса акаунта змінилася після відправки — `409 email_changed`; якщо ця ідентичність уже прив'язана — `409 oauth_already_linked`. Pending-прив'язка одного провайдера не скасовує pending-прив'язку іншого. Токен і лист пишуться в одній транзакції: лист — задача `oauth.verify-link` модуля `oauth` у [черзі](/backend/mail#листи-через-чергу) (слот `queue-jobs`, [`queue-jobs.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/oauth/queue-jobs.ts)), яку worker надсилає, лише поки токен чинний; збій SMTP більше не визначає відповідь callback'а, а з вимкненою поштою callback відповідає помилкою конфігурації, не видаючи токена.
- **Сповіщення «додано спосіб входу»** (feat-198, [`sign-in-method-notice.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/sign-in-method-notice.ts)). Прив'язана ідентичність входить в акаунт і після зміни чи скидання пароля та «вийти всюди», тому прив'язку до вже підтвердженого акаунта (підтверджене посилання або авторитетний Google) сервер оголошує окремо, а не як звичайний «новий вхід»: push `sign_in_method_added` і лист на адресу акаунта з назвою провайдера. Ім'я профілю провайдера цитується лише тоді, коли воно не схоже на адресу чи посилання і не містить керівних символів (`mailSafeDisplayName`), інакше лист каже просто «акаунт GitHub». Після коміту прив'язки лист ставиться в чергу як `email.notice` (без дедуплікації: друга ідентичність того самого провайдера отримує власне сповіщення) до продовження входу: збій постановки чи push лише логується, і сповіщення йде, навіть якщо сесію після прив'язки створити не вдалося. Claim оголошується як `account_claimed`, без цього листа.
- **Ліміти листів.** Кожен шлях, що надсилає лист підтвердження адреси, — лист «прив'язати провайдера», перший лист нового OAuth-користувача і його `resend` — до видачі токена й відправки списує ті самі бюджети, що й [прив'язка email зі сторінки акаунта](/backend/security): `linkEmailTarget` (адреса), `linkEmailUser` і `linkEmailUserCooldown` (акаунт). Вичерпаний бюджет: callback — редирект з `reason=too_many_attempts`, без токена й без скасування pending-посилання власника; `resend` — `429 rate_limited` з `reason: too_many_attempts` (feat-134); перший лист просто не надсилається (вхід лишається). Загальний ліміт OAuth-маршрутів за IP цього не замінює: атакуючий з багатьох IP не завалить скриньку жертви й не скасовуватиме її посилання знову й знову.
- **Перша адреса** нового користувача підтверджується посиланням `/verify-email` лише з сесії цього акаунта (`403 email_link_wrong_session` інакше), тож клік жертви в листі, який ініціював атакуючий, нічого не робить. Повторно надіслати лист: `POST /api/auth/oauth/email/resend` (залогінений користувач без email; адреса береться з `provider_email`, вводити її не треба).
- **Claim** — перший доказ володіння скринькою на акаунті з непідтвердженим email (авторитетний Google, підтверджене посилання прив'язки, [скидання пароля листом](/backend/auth)). В одній транзакції під блокуванням рядка: адреса перевіряється ще раз, `email_verified_at` виставляється, пароль і телефон обнуляються, видаляються всі OAuth-прив'язки й push-підписки, усі pending-токени й SMS-челенджі інвалідуються, `session_token` ротується (старі сесії відкликані, ADR 0002). Дані акаунта лишаються.

::: warning Уже розгорнуті копії шаблону
Записи, створені до цієї зміни, нові правила не перевіряють: користувачі GitHub/GitLab мають `email_verified_at` за відповіддю провайдера, користувачі Facebook — непідтверджений `email`, а вже прив'язані ідентичності просто входять. Скидання `email_verified_at` саме по собі **не** прибирає наявну прив'язку атакуючого: її видаляє claim, коли власник входить через авторитетний Google або скидає пароль. Запити нижче лише **позначають кандидатів** для ручної перевірки, а не доводять атаку:

```sql
-- прив'язки не-Google провайдерів, створені раніше за підтвердження адреси
SELECT u.id, u.email, o.provider, o.created_at, u.email_verified_at
FROM oauth_accounts o JOIN users u ON u.id = o.user_id
WHERE o.provider <> 'google' AND (u.email_verified_at IS NULL OR o.created_at < u.email_verified_at);
```

Для підтвердженого кандидата: видалити підозрілу прив'язку, скинути `email_verified_at`, ротувати `session_token`, повідомити власника й порадити скинути пароль.
:::

## Керування способами входу

Прив'язана ідентичність входить в акаунт незалежно від пароля: ні зміна, ні скидання пароля, ні «вийти всюди» її не прибирають. Тому власник бачить прив'язки й може прибрати зайву (feat-199, [`sign-in-methods-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/sign-in-methods-service.ts)); на фронтенді це блок «Способи входу» на сторінці акаунта.

| Маршрут                                 | Що робить                                                                                                                 |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/auth/sign-in-methods`         | прив'язки акаунта: `id`, `provider`, `name` (ім'я профілю, лише якщо його безпечно показати), `linkedAt`; і `hasPassword` |
| `POST /api/auth/sign-in-methods/unlink` | прибирає прив'язку `{ id }`                                                                                               |

Обидва маршрути — в окремій групі [`features/oauth/routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/routes.ts) з middleware і лімітом веб-групи `auth` (`session_web`, `csrf_guard`, `auth_guard`; 10 запитів на хвилину на маршрут). Відв'язування перевіряє:

- **Хто просить** (feat-245). Матриця повторного підтвердження ([двоетапний вхід](./mfa#повторне-підтвердження-step-up)): акаунт без MFA — свіжий пароль (`POST /api/auth/reauth`), акаунт без пароля — вхід через соцмережу не старший за 10 хвилин, акаунт з MFA — свіжий код TOTP. Інакше `403` з `reason: reauth_required` і доказами в `details.proofs` (або `sign_in_again_required`).
- **Чия прив'язка.** Прив'язку шукають серед прив'язок цього користувача; чужий `id` дає `404`, як і неіснуючий.
- **Чи не остання.** Акаунт без пароля не може прибрати останню прив'язку: `409` з `reason: last_sign_in_method`. Це рішення приймається на рядку користувача під блокуванням (`FOR UPDATE`), тож два одночасні запити не приберуть обидві прив'язки. Телефон чи пошта без пароля способом входу не вважаються: спершу треба встановити пароль.
- **Чи сесія ще чинна.** Відкликана сесія (`users.session_token` уже інший) або видалений запис сесії — `401`.

Після відв'язування власник отримує push `sign_in_method_removed`.

**Скидання пароля** прив'язок не прибирає. Відповідь `reset-password` і `reset-phone/complete` містить `signInMethods` — провайдерів, що лишилися прив'язаними; сторінка після скидання їх показує. На адресу акаунта йде лист «пароль скинуто» з тим самим списком і посиланням на сторінку акаунта ([`password-reset-notice-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/password-reset-notice-service.ts)). Лист надсилається без очікування; його збій скидання не скасовує.

## Що потрібно, щоб це запрацювало

### 1. Зареєструвати застосунок у провайдера

У консолі розробника кожного провайдера створіть OAuth-застосунок і отримайте **Client ID** і **Client Secret**.

| Провайдер | Де створити                                                                                                    | Які дозволи запитує бекенд              |
| --------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Google    | [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials), тип «Web application» | `openid`, `profile`, `email` (+ PKCE)   |
| Facebook  | [Meta for Developers](https://developers.facebook.com/apps/), продукт «Facebook Login»                         | `email`, `public_profile`               |
| GitHub    | [GitHub → Settings → Developer settings → OAuth Apps](https://github.com/settings/developers)                  | `user:email` (+ PKCE)                   |
| GitLab    | [GitLab → Preferences → Applications](https://gitlab.com/-/user_settings/applications)                         | `openid`, `email`, `read_user` (+ PKCE) |

GitLab підключено до `https://gitlab.com`. Для власного інстансу GitLab змініть адреси в константах `GITLAB_AUTHORIZATION_ENDPOINT`, `GITLAB_TOKEN_ENDPOINT` і у `fetchGitLabUserInfo()` ([`oauth-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-service.ts)).

::: warning GitLab: увімкніть scopes `openid` і `email`
Бекенд запитує в GitLab `openid`, `email` і `read_user`: ознаку підтвердження email (`email_verified`) GitLab віддає лише через OpenID Connect. У налаштуваннях OAuth-застосунку GitLab (**Preferences → Applications** → ваш застосунок) мають бути позначені всі три scopes.

Якщо застосунок створено раніше лише з `read_user`, **оновіть його до деплою цієї версії**: інакше GitLab відхилить авторизацію з помилкою `invalid_scope`, і вхід через GitLab перестане працювати. Деталі — [GitLab як OpenID Connect provider](https://docs.gitlab.com/integration/openid_connect_provider/).
:::

### 2. Вказати Redirect URI

У налаштуваннях застосунку провайдера додайте **Authorized redirect URI**. Він має вести на callback бекенду і **точно** збігатися з тим, що в `.env`:

```text
https://app.example.com/api/auth/oauth/<provider>/callback
```

Провайдер поверне браузер саме на цю адресу, і браузер має надіслати туди cookie сесії, створеної на кроці redirect. Тому домен у Redirect URI — той, на якому користувач відкрив застосунок.

::: tip Локальна розробка
У dev фронтенд працює на `http://localhost:5173`, а Vite проксіює `/api` на бекенд. Вказуйте Redirect URI через порт фронтенду: `http://localhost:5173/api/auth/oauth/google/callback`. Якщо вказати `:3000`, cookie сесії з `:5173` туди не дійде і вхід завершиться `Missing OAuth parameters`. Google і GitHub дозволяють `http://localhost`; Facebook вимагає HTTPS для всього, крім `localhost`.
:::

### 3. Заповнити `.env`

```bash
GOOGLE_CLIENT_ID=<client-id>
GOOGLE_CLIENT_SECRET=<client-secret>
GOOGLE_REDIRECT_URI=http://localhost:5173/api/auth/oauth/google/callback

# куди повернути користувача після входу (необов'язково)
OAUTH_FRONTEND_SUCCESS_URL=/?oauth=success
OAUTH_FRONTEND_ERROR_URL=/?error=oauth_failed
```

Так само для `FACEBOOK_*`, `GITHUB_*` і `GITLAB_*`. Повний список змінних — [Конфігурація → OAuth](/backend/configuration#oauth). Client Secret — секрет: не комітьте його.

Перезапустіть бекенд і відкрийте `http://localhost:5173/api/auth/oauth/google/redirect` — вас має перекинути на сторінку входу Google.

::: info Ненастроєний провайдер
Три змінні провайдера — одна [група](/backend/configuration#порожні-значення) (`readOAuthConfig` у [`config/oauth.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/oauth.ts)):

- **задано всі три** (`*_CLIENT_ID`, `*_CLIENT_SECRET`, `*_REDIRECT_URI`) — провайдер увімкнено;
- **не задано жодної** — провайдер вимкнено: його немає в `GET /api/auth/oauth/providers`, тож і кнопки немає, а прямий перехід на `/api/auth/oauth/<provider>/redirect` повертає `404 Provider not configured`;
- **задано лише деякі** — сервер не стартує: `Invalid OAuth configuration: OAuth provider <name> is partly configured: …` (перевірка модуля [`app/modules/oauth/config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/oauth/config.ts)).
  :::

### Типові помилки

Усі помилки callback ведуть на `OAUTH_FRONTEND_ERROR_URL` (статус `302`); причину видно в логах бекенду (`oauth callback failed`).

| Повідомлення в логах                  | Причина                                                                                                                                                                                                            |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Missing OAuth parameters`            | у callback немає `code`/`state`, у сесії немає `oauthState` (інший домен, інший браузер, сесія протермінувалась, користувач скасував вхід) або для провайдера з PKCE немає `oauthCodeVerifier`                     |
| `OAuth state mismatch`                | `state` не збігся: старе посилання або callback з чужої сесії                                                                                                                                                      |
| `OAuth code exchange failed`          | невірний Client Secret, Redirect URI не збігається з зареєстрованим, `code` уже використаний                                                                                                                       |
| `oauth provider returned empty email` | користувач не дав доступу до email або в нього немає підтвердженої адреси                                                                                                                                          |
| `oauth link mail enqueued`            | користувач з таким email уже є, а провайдер не є власником скриньки: на адресу акаунта пішов лист підтвердження прив'язки, фронтенд отримує `?oauth=link_pending` (див. [Прив'язка за email](#прив-язка-за-email)) |
| `Provider not configured: <name>`     | для провайдера не задано жодної з трьох змінних `*_CLIENT_ID`, `*_CLIENT_SECRET`, `*_REDIRECT_URI` (частково заданий провайдер не дає серверу стартувати)                                                          |
| `Unsupported provider: <name>`        | у URL провайдер, якого немає в `SUPPORTED_PROVIDERS`                                                                                                                                                               |

## Як додати нового провайдера

Нижче приклад для **Discord**. `arctic` підтримує понад 50 провайдерів ([список](https://arcticjs.dev/)), і для кожного кроки однакові. Змінюються чотири файли: спільний тип у `shared`, конфіг [`config/oauth.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/oauth.ts), сервіс [`oauth-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-service.ts) і кнопка у фронтенді. Маршрути змінювати не треба: `:provider` у URL уже приймає будь-яке ім'я, а невідоме відхиляє сервіс. Після кроків 1–4 `pnpm --filter backend typecheck` і `pnpm --filter frontend typecheck` проходять.

### 1. Тип провайдера

Почніть зі спільного типу: від нього залежать бекенд і фронтенд. Додайте `'discord'` в `OAuthProviderSchema` у [`shared/src/responses/oauth-controller.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/responses/oauth-controller.ts):

```ts
export const OAuthProviderSchema = type.enumerated(
    'google',
    'facebook',
    'github',
    'gitlab',
    'discord',
)
```

Тоді `GET /api/auth/oauth/providers` зможе повернути `discord`, а сповіщення «додано / прибрано спосіб входу» приймуть його як `provider`.

### 2. Конфіг і змінні оточення

У [`config/oauth.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/oauth.ts) чотири місця:

```ts
export const OAUTH_ENV_SPEC = declareEnv({
    // ...
    DISCORD_CLIENT_ID: 'disable',
    DISCORD_CLIENT_SECRET: 'disable',
    DISCORD_REDIRECT_URI: 'disable',
    // ...
})

type Provider = 'google' | 'facebook' | 'github' | 'gitlab' | 'discord'

export interface OAuthConfig {
    // ...
    discord: OAuthProviderConfig
}

export function readOAuthConfig(source: NodeJS.ProcessEnv = env): OAuthConfig {
    // ...
    return {
        // ...
        discord: provider('discord'),
        // ...
    }
}
```

`provider('discord')` читає `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` і `DISCORD_REDIRECT_URI` як одну групу: усі три — увімкнено, жодної — вимкнено, частина — сервер не стартує (див. [Ненастроєний провайдер](#_3-заповнити-env)). Семантика `'disable'` обов'язкова для змінних групи: інша кидає помилку під час завантаження конфігу.

Додайте ці три змінні в `packages/backend/.env.optional.example`, у `env.variables` маніфесту модуля [`modules/oauth/module.json`](https://github.com/Blazheiko/vibe-template/blob/main/modules/oauth/module.json) і в таблицю на сторінці [Конфігурація](/backend/configuration#oauth).

### 3. Сервіс

У [`oauth-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-service.ts) додайте клас `Discord` до імпорту з `arctic`, ім'я — до `SUPPORTED_PROVIDERS` (він має тип `satisfies readonly OAuthProvider[]`, тож без кроку 1 не компілюється), фабрику клієнта і читання профілю:

```ts
import { CodeChallengeMethod, Discord, Facebook, Google, OAuth2Client /* , ... */ } from 'arctic'

const SUPPORTED_PROVIDERS = [
    'google',
    'facebook',
    'github',
    'gitlab',
    'discord',
] as const satisfies readonly OAuthProvider[]

function createDiscordClient(): Discord {
    return new Discord(
        oauthConfig.discord.clientId,
        oauthConfig.discord.clientSecret,
        oauthConfig.discord.redirectUri,
    )
}

// профіль користувача → OAuthUserInfo
async function fetchDiscordUserInfo(accessToken: string): Promise<OAuthUserInfo> {
    const data = await fetchJsonObject('https://discord.com/api/users/@me', {
        Authorization: `Bearer ${accessToken}`,
    })
    const id = typeof data['id'] === 'string' ? data['id'] : ''
    const avatarHash = typeof data['avatar'] === 'string' ? data['avatar'] : null
    return {
        id,
        email: typeof data['email'] === 'string' ? data['email'] : '',
        name: typeof data['global_name'] === 'string' ? data['global_name'] : '',
        avatar:
            avatarHash !== null
                ? `https://cdn.discordapp.com/avatars/${id}/${avatarHash}.png`
                : null,
        // `verified` у Discord каже, що адресу колись перевірили, а не що скринька його:
        // адресу підтверджує лист.
        emailTrust: 'unverified',
    }
}
```

`fetchJsonObject` уже обмежує запит дедлайном `OAUTH_PROVIDER_TIMEOUT_MS` і перетворює відповідь поза `2xx` чи не-об'єкт на помилку входу. Поле `emailTrust` обов'язкове: воно вирішує, чи можна одразу прив'язати вхід до наявного користувача з тим самим email, чи лише через лист підтвердження (див. [Прив'язка за email](#прив-язка-за-email)). `authoritative` ставте, лише коли провайдер сам є власником скриньки (як Google для Gmail і Workspace); ознаки «email підтверджено» для цього замало, тож для решти — `unverified`, як для GitHub, GitLab і Facebook.

У `getAuthorizationUrl` додайте гілку перед GitLab (вона йде останньою як «інакше»):

```ts
if (provider === 'discord') {
    const codeVerifier = generateCodeVerifier()
    const url = createDiscordClient().createAuthorizationURL(state, codeVerifier, [
        'identify',
        'email',
    ])
    return Result.ok({ url: url.toString(), state, codeVerifier })
}
```

У `handleCallback` — гілку обміну коду перед GitLab; обмін, як і в інших провайдерів, обгорнутий у `withinProviderDeadline`, щоб завислий провайдер не тримав запит:

```ts
} else if (provider === 'discord') {
    logger.info('provider discord')
    const tokens = await withinProviderDeadline(
        createDiscordClient().validateAuthorizationCode(code, codeVerifier),
    )
    userInfo = await fetchDiscordUserInfo(tokens.accessToken())
} else {
    logger.info('provider gitlab')
    // ...
}
```

**PKCE.** `handleCallback` вимагає збережений `codeVerifier` для кожного провайдера, крім `facebook` (інакше `Missing OAuth parameters`), тож новий провайдер має надсилати PKCE: згенеруйте `codeVerifier` через `generateCodeVerifier()` і поверніть його з `getAuthorizationUrl` — контролер збереже його в сесії. Сигнатури `createAuthorizationURL` і `validateAuthorizationCode` у класах `arctic` відрізняються: Google вимагає verifier, Facebook його не приймає, Discord приймає verifier або `null`. Для GitHub і GitLab готові класи `arctic` PKCE не надсилають, тому сервіс бере загальний `OAuth2Client` тієї ж бібліотеки (`createAuthorizationURLWithPKCE`, `validateAuthorizationCode` з verifier). Провайдер без PKCE потребує ще й зміни перевірки `provider !== 'facebook'` у `handleCallback`. Дивіться сторінку провайдера в документації `arctic`.

Решту робить спільний код: пошук або створення користувача, запис у `oauth_accounts` з `provider = 'discord'`, `auth.login` і редирект. Колонка `provider` має довжину 50 символів, тож міграція БД не потрібна.

### 4. Фронтенд і назви

У [`SocialAuthButtons.vue`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/components/SocialAuthButtons.vue) додайте назву в `LABELS` (без неї `pnpm --filter frontend typecheck` падає, бо `LABELS` має тип `Record<OAuthProvider, string>`) і за бажанням іконку:

```ts
const LABELS: Record<OAuthProvider, string> = {
    google: 'Google',
    // ...
    discord: 'Discord',
}
```

Ще два словники назв не перевіряються типом, і без запису в них користувач побачить сире `discord`: [`oauth-provider-label.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/oauth-provider-label.ts) (сторінка акаунта, сповіщення) і [`oauth-provider-titles.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/oauth-provider-titles.ts) (листи бекенду).

Окремо прописувати кнопку не треба: вона з'явиться сама, щойно на бекенді будуть задані змінні `DISCORD_*`. Посилання формує компонент (`/api/auth/oauth/discord/redirect`); це звичайне посилання, а не `fetch`, бо браузер має сам перейти на сторінку провайдера.

### 5. Перевірка

1. Зареєструйте застосунок у [Discord Developer Portal](https://discord.com/developers/applications), Redirect URI — `http://localhost:5173/api/auth/oauth/discord/callback`.
2. Заповніть `DISCORD_*` у `.env`, перезапустіть бекенд. Сервер стартує без `Invalid OAuth configuration`.
3. Переконайтесь, що `GET /api/auth/oauth/providers` повертає `discord`, натисніть кнопку, дозвольте доступ — вас поверне на `/?oauth=success` уже залогіненим. У таблиці `oauth_accounts` з'явиться рядок з `provider = 'discord'`.
4. Запустіть `pnpm --filter backend typecheck`, `pnpm --filter frontend typecheck` і `pnpm --filter backend test`.
