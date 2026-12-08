---
sidebar:
    group: integrations
    order: 20
---

# Пошта

Бекенд надсилає листи через SMTP за допомогою [nodemailer](https://nodemailer.com/). Канал вимкнено, доки не задано змінні `SMTP_*`: їх перелік і значення за замовчуванням описані в [Конфігурації](/backend/configuration). Push-сповіщення описано окремо: [Web Push сповіщення](/backend/web-push-notification).

## Транспорт

Сервіс [`email-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/services/notifications/email-service.ts) створює один лінивий `nodemailer`-транспорт (`createTransport`) з `host`, `port`, `secure`, опційними `requireTLS`/`ignoreTLS` та `auth` (лише якщо задані і `SMTP_USER`, і `SMTP_PASSWORD`). Налаштування беруться з [`config/mail.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/mail.ts).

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

Далі валідуються вхідні дані (порожній `subject`, відсутні і `text`, і `html`, порожній список отримувачів, порожній відправник) — це `badRequest`. Збій SMTP кидається як виняток ([ADR 0004](https://github.com/Blazheiko/vibe-template/blob/main/docs/adr/0004-result-for-expected-outcomes.md)): HTTP-запит, що чекає на лист, отримує 500 з одним записом у лозі, а фонова відправка ловить виняток і логує його сама (`Unexpected error while sending … in background`). Окремого запису `Failed to send email` (з адресою отримувача) більше немає. Успіх логується як `Email sent` з `messageId`, `accepted`, `rejected`; адреси в цьому записі замасковані (`maskEmailForLogs`), а викликач отримує їх як є.

::: warning Наслідок для auth-флоу
Оскільки збій `send()` кидається, при вимкненому SMTP запити, що чекають на лист (наприклад, привʼязка email), завершуються помилкою сервера, а не «тихо» успіхом. Фонові відправки (лист після реєстрації, «забули пароль») відповідають як звичайно і лише логують збій. Для локальної розробки без SMTP цей шлях не працює — див. [Локальне тестування](#локальне-тестування).
:::

## Які листи надсилаються

Шаблонів-файлів і i18n немає: тема, `text` та `html` будуються в коді, англійською. Верстка в одному місці — `renderBrandedEmail` у [`email-templates.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/services/notifications/email-templates.ts) (палітра `EMAIL_BRAND`; `escapeHtml` екранує кожне поле: ім'я, посилання, а також `preheader`, `eyebrow`, `title`, `intro`, текст кнопки й `footer`, бо виклик може вставити в них зовнішні дані, як лист прив'язки OAuth вставляє ім'я з профілю провайдера в `intro`, feat-108); кожна з функцій нижче лише передає слова й тип дії (кнопка з запасним посиланням або одне посилання). Побайтово лист закріплено файлами в [`__snapshots__`](https://github.com/Blazheiko/vibe-template/tree/main/packages/backend/src/app/services/auth/__snapshots__).

**Імена в листах** (feat-203). Екранування не дає імені стати розміткою, але поштові клієнти самі роблять посиланням усе, що схоже на адресу, а текстова частина зберігає переноси рядків. Ім'я — це текст, який хтось увів, і цей хтось не обов'язково власник скриньки: реєстрація чужої адреси з «іменем» на кшталт «your account is locked, sign in at …» змушувала продукт надіслати це речення від свого імені. Тому діють три правила. Лист на адресу, яку ще **ніхто не підтвердив** (підтвердження email, прив'язка нової адреси), ні до кого не звертається на ім'я. Лист на адресу акаунта (скидання пароля, прив'язка OAuth) звертається на ім'я, лише коли адресу акаунта підтверджено (`mailAddresseeName`). І будь-яке ім'я, яке все ж цитується, — зокрема ім'я профілю провайдера в листі прив'язки OAuth — проходить `mailSafeDisplayName`: без ознак посилання чи адреси (`/`, `:`, `@`, `\`, `www.`, доменне закінчення), без керівних символів, в один рядок, до 60 символів; інакше воно не цитується зовсім. `renderBrandedEmail` застосовує цю перевірку до звертання сам, хай хто його викликає.

| Лист                                                                  | Функція-шаблон                                   | Де викликається                                                                                                                                                                      |
| --------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Підтвердження email («Confirm your email»)                            | `buildEmailContent`                              | [`email-verification-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/services/auth/email-verification-service.ts)                         |
| Прив'язка нового email до акаунта                                     | `buildLinkEmailContent`                          | [`email-verification-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/services/auth/email-verification-service.ts)                         |
| Скидання пароля                                                       | `buildResetEmailContent`                         | [`password-reset-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/services/auth/password-reset-service.ts)                                 |
| Прив'язка OAuth-провайдера до акаунта («Link GitHub to your account») | `renderBrandedEmail` напряму (`startMailedLink`) | [`oauth-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-service.ts), див. [OAuth](/backend/oauth#прив-язка-за-email) |

Посилання в листах містять сирий токен, а в БД зберігається лише його хеш. Деталі флоу — у [Автентифікації](/backend/auth#способи-входу).

## Тестовий лист: `mail:test`

Скрипт [`send-test-email.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/scripts/send-test-email.ts) (`tsx`, підвантажує `.env` через `dotenv/config`) надсилає простий лист через той самий `emailService`:

```bash
pnpm --filter backend mail:test you@example.com "Optional subject"
```

Без отримувача скрипт друкує usage і завершується з кодом `1`. При помилці друкує `Failed to send test email: <причина>` (наприклад `Email service is disabled`) і теж повертає `1`; при успіху — `Message ID` та прийнятих отримувачів. Див. також [Скрипти](/reference/scripts).

Юніт-тести сервісу — [`email-service.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/services/notifications/email-service.spec.ts).

## Локальне тестування

У [`docker-compose.yml`](https://github.com/Blazheiko/vibe-template/blob/main/docker-compose.yml) є сервіс `mailpit`, який перехоплює всі вихідні листи: SMTP на `127.0.0.1:1025`, веб-інтерфейс на `http://localhost:8025`. Підніміть його (`make services-up` або `pnpm services:up`, лише його — `make services-up ARGS=mailpit`), задайте `SMTP_ENABLED=true`, `SMTP_HOST=127.0.0.1`, `SMTP_PORT=1025`, `SMTP_REQUIRE_TLS=false`, `SMTP_IGNORE_TLS=true`, `SMTP_FROM_EMAIL=noreply@example.com` без логіна/пароля і перевірте `pnpm --filter backend mail:test you@example.com`. Контейнер застосунку з профілю `app` уже налаштований на `mailpit`.

Юніт-тести: `pnpm --filter backend test`.
