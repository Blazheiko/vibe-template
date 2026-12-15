---
sidebar:
    group: integrations
    order: 20
---

# Пошта

Бекенд надсилає листи через SMTP за допомогою [nodemailer](https://nodemailer.com/). Канал вимкнено, доки не задано змінні `SMTP_*`: їх перелік і значення за замовчуванням описані в [Конфігурації](/backend/configuration). Push-сповіщення описано окремо: [Web Push сповіщення](/backend/web-push-notification).

## Транспорт

Сервіс [`email-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/notifications/email-service.ts) створює один лінивий `nodemailer`-транспорт (`createTransport`) з `host`, `port`, `secure`, опційними `requireTLS`/`ignoreTLS` та `auth` (лише якщо задані і `SMTP_USER`, і `SMTP_PASSWORD`). Налаштування беруться з [`config/mail.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/mail.ts).

Публічний API — об'єкт `emailService`:

- `isConfigured(): boolean` — чи пройдена перевірка конфігурації;
- `send(input: SendEmailInput): Promise<AppResult<SendEmailOutput>>` — повертає `Result` (`better-result`), не кидає винятків.

`SendEmailInput` підтримує `to`, `cc`, `bcc`, `replyTo` (рядок, `{ email, name? }` або масив), `subject`, `text`/`html`, `from` та `attachments`. Якщо `from` не задано, використовується `SMTP_FROM_NAME <SMTP_FROM_EMAIL>`; якщо `replyTo` не задано — `SMTP_REPLY_TO` з конфігу.

## Поведінка, коли SMTP вимкнено

Пошта **не підміняється логуванням**. Перед кожною відправкою `send()` перевіряє конфігурацію і при помилці пише `logger.warn` та повертає `Result.err(internalMessage(...))`. Можливі причини:

- `Email service is disabled` — `SMTP_ENABLED` не `true`;
- `SMTP_HOST is not configured`;
- `SMTP_FROM_EMAIL is not configured`;
- `SMTP_USER and SMTP_PASSWORD must be configured together`.

Далі валідуються вхідні дані (порожній `subject`, відсутні і `text`, і `html`, порожній список отримувачів, порожній відправник) — це `badRequest`. Збій SMTP кидається як виняток ([ADR 0004](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0004-result-for-expected-outcomes.md)). Успіх логується як `Email sent` з `messageId`, `accepted`, `rejected`; адреси в цьому записі замасковані (`maskEmailForLogs`), а викликач отримує їх як є. `configurationError()` повертає причину перевірки вище або `null`.

Що робить застосунок із вимкненою поштою, вирішується **до** постановки будь-чого в чергу (див. [Листи через чергу](#листи-через-чергу)): публічне «забули пароль» і далі відповідає загальним повідомленням, запит, що чекає на посилання (прив'язка email, лист прив'язки OAuth), відповідає помилкою конфігурації без видачі токена, лист після реєстрації й повідомлення пропускаються з одним рядком у лозі, а сама дія (реєстрація, вхід, зміна пароля) вдається.

## Листи через чергу

Жоден запит не надсилає лист сам: кожна з восьми відправок застосунку йде через [чергу задач](/backend/queue) (feat-449). Запит ставить задачу; worker надсилає лист і повторює збій транспорту зі зростаючою затримкою. Закомічена задача переживає рестарт, а збій SMTP більше не визначає HTTP-відповідь.

| Тип задачі                    | Що надсилає                                                                                                                                                                 | Хто ставить                                                                                                                                                                                                                           |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth.password-reset-request` | сама нічого: видає токен скидання й ставить `email.password-reset`                                                                                                          | `POST /api/auth/forgot-password`, для будь-якої адреси ([`password-reset-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/password-reset-service.ts))                         |
| `email.password-reset`        | посилання скидання пароля                                                                                                                                                   | задача запиту вище                                                                                                                                                                                                                    |
| `email.verify-registration`   | посилання підтвердження реєстрації                                                                                                                                          | реєстрація, `resend-verification-email`, вхід у непідтверджений акаунт ([`email-verification-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/email-verification-service.ts)) |
| `email.verify-link`           | посилання, що підтверджує адресу, додану до акаунта без неї                                                                                                                 | `link-email/start`, перша адреса OAuth-акаунта і її повторна відправка                                                                                                                                                                |
| `oauth.verify-link`           | лист «прив'язати провайдера» (модуль `oauth`, [`queue-jobs.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/oauth/queue-jobs.ts)) | callback OAuth, що знайшов акаунт із цією адресою ([OAuth](/backend/oauth#прив-язка-за-email))                                                                                                                                        |
| `email.notice`                | повідомлення безпеки без токена: скидання пароля, зміна других факторів, доданий спосіб входу, новий вхід                                                                   | чотири повідомлення, після коміту своєї зміни                                                                                                                                                                                         |

**Лист із токеном.** Токен і його задача пишуться **в одній транзакції** ([`issueTokenWithEmail`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/notifications/queued-email-service.ts) поверх `issueTokenLocked`, чий `afterIssue` виконується в транзакції токена, яку комітить `withTransactionResult`): збій по дорозі (відмова на заблокованому рядку, вставка, постановка) відкочує обидва, і попереднє посилання лишається чинним. Конфігурація пошти перевіряється першою, до блокування рядка користувача. Ці задачі `sensitive`: сирий токен, адреса й дані для рендера зашифровані в таблиці й стираються, щойно задача `done` чи `dead`. Перед відправкою задача перевіряє, що її токен ще чинний (`isPendingById`: не використаний і не прострочений за годинником БД); токен, анульований чи прострочений тим часом, завершує задачу `done` з позначкою `skipped_stale` без листа.

**Публічне «забули пароль»** іде однаковим шляхом для наявного й відсутнього акаунта: після лімітів запит не шукає акаунт і нічого не блокує; він ставить `auth.password-reset-request` (`sensitive`, ключ дедуплікації — HMAC нормалізованої адреси: одна відкрита заявка на адресу) і відповідає загальним повідомленням, зокрема коли постановка впала (лог). Акаунт шукає worker: немає, або без адреси, — `done` з `no_account`. Інакше токен, його лист і `done` заявки комітяться разом із перевіркою `claim_token` (`completeJobIn`): падіння після коміту лишає заявку виконаною без другого токена; спроба, перехоплена до коміту, не лишає нічого.

**Що задача робить із відповіддю `send()`:** throw (транспорт) — повтор (`transport_error`); помилка конфігурації — одразу `dead` з `mail_not_configured`; лист, який сервіс відхилив (тема, вміст, отримувач), — одразу `dead` з `invalid_message`. У `last_error` і логах — лише код, ніколи текст SMTP, посилання чи адреса.

**Повідомлення** (`email.notice`) несуть уже відрендерений лист (без посилання, що діє на акаунт, але з адресою, а для нового входу — з IP і браузером: задача `sensitive`, зашифрована в таблиці й стерта, щойно `done` чи `dead`) і ставляться після коміту своєї зміни; дія чекає на постановку, крім другого кроку MFA, чий хук ядра синхронний. З вимкненою поштою нічого не ставиться, у лог іде один рядок. Новий вхід — одне відкрите повідомлення на сесію (ключ `new-sign-in:<user>:<session>`); решта повідомлень ключа дедуплікації не має: два повідомлення — дві події (акаунт може прив'язати дві ідентичності одного провайдера, і друге повідомлення не має ховатися за першим).

::: warning «Рівно одного листа» немає
Доставка — щонайменше один раз. Закомічена задача надсилається, якщо worker обробив її, поки лишаються спроби, а токен ще чинний на момент перевірки; простій, довший за TTL токена, чи вичерпані спроби дають `skipped_stale` або `dead` без листа, і користувач робить новий запит. Застарілий лист пропускається лише за станом на момент перевірки: токен може бути анульований одразу після неї, дві спроби (після перехоплення) можуть обидві побачити чинний токен, а якщо SMTP прийняв лист, але `done` не записано, лист піде ще раз із тим самим одноразовим посиланням. `dead`-лист із токеном вручну не повторюється (`queue:retry` відмовляє: payload стерто); новий запит створює новий токен. Див. [ADR 0009](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0009-job-queue-on-postgres.md).
:::

## Які листи надсилаються

Шаблонів-файлів і i18n немає: тема, `text` та `html` будуються в коді, англійською. Верстка в одному місці — `renderBrandedEmail` у [`email-templates.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/notifications/email-templates.ts) (палітра `EMAIL_BRAND`; `escapeHtml` екранує кожне поле: ім'я, посилання, а також `preheader`, `eyebrow`, `title`, `intro`, текст кнопки й `footer`, бо виклик може вставити в них зовнішні дані, як лист прив'язки OAuth вставляє ім'я з профілю провайдера в `intro`, feat-108); кожна з функцій нижче лише передає слова й тип дії (кнопка з запасним посиланням або одне посилання). Побайтово лист закріплено файлами в [`__snapshots__`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/shared/auth/__snapshots__).

**Імена в листах** (feat-203). Екранування не дає імені стати розміткою, але поштові клієнти самі роблять посиланням усе, що схоже на адресу, а текстова частина зберігає переноси рядків. Ім'я — це текст, який хтось увів, і цей хтось не обов'язково власник скриньки: реєстрація чужої адреси з «іменем» на кшталт «your account is locked, sign in at …» змушувала продукт надіслати це речення від свого імені. Тому діють три правила. Лист на адресу, яку ще **ніхто не підтвердив** (підтвердження email, прив'язка нової адреси), ні до кого не звертається на ім'я. Лист на адресу акаунта (скидання пароля, прив'язка OAuth) звертається на ім'я, лише коли адресу акаунта підтверджено (`mailAddresseeName`). І будь-яке ім'я, яке все ж цитується, — зокрема ім'я профілю провайдера в листі прив'язки OAuth — проходить `mailSafeDisplayName`: без ознак посилання чи адреси (`/`, `:`, `@`, `\`, `www.`, доменне закінчення), без керівних символів, в один рядок, до 60 символів; інакше воно не цитується зовсім. `renderBrandedEmail` застосовує цю перевірку до звертання сам, хай хто його викликає.

| Лист                                                                  | Функція-шаблон           | Де викликається                                                                                                                                                                                          |
| --------------------------------------------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Підтвердження email («Confirm your email»)                            | `buildEmailContent`      | [`email-verification-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/email-verification-service.ts)                                             |
| Прив'язка нового email до акаунта                                     | `buildLinkEmailContent`  | [`email-verification-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/email-verification-service.ts)                                             |
| Скидання пароля                                                       | `buildResetEmailContent` | [`password-reset-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/password-reset-service.ts)                                                     |
| Прив'язка OAuth-провайдера до акаунта («Link GitHub to your account») | `renderOAuthLinkEmail`   | [`oauth-link-mail-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-link-mail-service.ts), див. [OAuth](/backend/oauth#прив-язка-за-email) |

Кожна функція рендерить лист у worker'і з payload задачі. Посилання в листах містять сирий токен, а в БД зберігається лише його хеш (задача тримає сирий токен зашифрованим, доки не стане `done` чи `dead`). Деталі флоу — у [Автентифікації](/backend/auth#способи-входу).

## Тестовий лист: `mail:test`

Скрипт [`send-test-email.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/send-test-email.ts) (`tsx`, підвантажує `.env` через `dotenv/config`) надсилає простий лист через той самий `emailService`:

```bash
pnpm --filter backend mail:test you@example.com "Optional subject"
```

Без отримувача скрипт друкує usage і завершується з кодом `1`. При помилці друкує `Failed to send test email: <причина>` (наприклад `Email service is disabled`) і теж повертає `1`; при успіху — `Message ID` та прийнятих отримувачів. Див. також [Скрипти](/reference/scripts).

Юніт-тести сервісу — [`email-service.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/notifications/email-service.spec.ts).

## Локальне тестування

У [`docker-compose.yml`](https://github.com/Blazheiko/vibe-template/blob/main/docker-compose.yml) є сервіс `mailpit`, який перехоплює всі вихідні листи: SMTP на `127.0.0.1:1025`, веб-інтерфейс на `http://localhost:8025`. Підніміть його (`make services-up` або `pnpm services:up`, лише його — `make services-up ARGS=mailpit`), задайте `SMTP_ENABLED=true`, `SMTP_HOST=127.0.0.1`, `SMTP_PORT=1025`, `SMTP_REQUIRE_TLS=false`, `SMTP_IGNORE_TLS=true`, `SMTP_FROM_EMAIL=noreply@example.com` без логіна/пароля і перевірте `pnpm --filter backend mail:test you@example.com`. Контейнер застосунку з профілю `app` уже налаштований на `mailpit`.

Юніт-тести: `pnpm --filter backend test`.
