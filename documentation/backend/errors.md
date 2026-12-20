---
sidebar:
    group: backend
    order: 105
---

# Помилки й відповіді

Кожна помилка, що виходить із сервера, має одну форму: HTTP-тіло `{ status: 'error', code, message, reason?, details? }`, WS-відповідь — те саме тіло в `data` (помилка контролера чи middleware) або конверт `{ code, message, reason?, details? }` в `error` (транспортна помилка). `code` — загальний клас помилки з [`ErrorCode`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/errors/error-codes.ts), `message` — текст для журналу й розробника, `reason` — машинний код, за яким клієнт діє або показує власний текст. Як сервіс повертає помилку, описано в [Сервісах](/backend/services#результати-та-помилки), як контролер її відповідає — у [Контролерах](/backend/controllers#мапінг-помилок).

## Каталог `reason`

Усі допустимі значення `reason` — у [`shared/src/errors/reasons.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/errors/reasons.ts): об'єкт `ErrorReason` (`as const`), згрупований за доменом, і тип `ErrorReason` — об'єднання його значень. `CsrfRejectReason`, `CURRENT_SESSION_REASON`, `LOGOUT_RETRY_REASON` і `MFA_REASONS` (`shared/mfa`) — частини того самого каталогу.

- **Під час компіляції.** Хелпери [`errors.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/errors.ts) (`badRequest`, `unauthorized`, `forbidden`, `conflict`, `rateLimited`, …), `AppError`, `createWsErrorEnvelope` і `HttpError.reason()` приймають лише `ErrorReason`: рядок, зібраний із частин чи переданий змінною типу `string`, не компілюється.
- **Схема відповіді** `CanonicalErrorResponseSchema` лишає `reason: string`. Якби вона обмежувала `reason` каталогом, перевірка відповіді (`RESPONSE_VALIDATION_CONTRACT=strict`) перетворила б невідомий код контролера на 500 ще до транспорту, а той самий код від middleware — ні.
- **Під час роботи** — одна перевірка на виходах транспорту (нижче).

Внутрішні сигнали сервісу на дріт не виходять і в каталог не входять: це окремі варіанти результату. Наприклад, `issueTokenLocked` ([`one-time-token.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/one-time-token.ts)) приймає `skip(user)`: `sendVerificationEmail` ([`email-verification-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/email-verification-service.ts)) повертає з нього `{ kind: 'already_verified' }` для вже підтвердженої пошти як значення, а не `badRequest` із `reason`. Діагностичні причини в журналі (`reason` у полях логу, статус сіда) — вільний текст і теж поза каталогом.

## Перевірка на виходах

[`guardErrorReason(payload, { route, transport })`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/errors/error-reason-guard.ts) викликається в кожній точці, через яку помилка залишає сервер:

| Вихід                                                                                                                                                                    | Що перевіряється                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP `sendResponse` ([server.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/start/server.ts))                                      | payload-об'єкт зі `status: 'error'`: помилки контролерів, middleware (`csrf_guard`, `can:`, `auth_guard`), маршрути без `ResponseSchema` |
| HTTP `sendErrorResponse`                                                                                                                                                 | тіло кинутої помилки (`HttpError` із `reason()`)                                                                                         |
| WS `createWsErrorEnvelope` ([ws-error-envelope.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/network/ws-error-envelope.ts)) | кожен транспортний конверт                                                                                                               |
| WS-диспетчер ([ws-api-dispatcher.ts](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/routing/ws-api-dispatcher.ts))                     | `data` і `error` відповіді на **кожному** шляху: обробник, middleware (`ws_can:*`), rate limit, кинута помилка                           |

Результат однаковий для контролера й middleware, HTTP і WS: статус і `code` зберігаються, невідомий `reason` прибирається з відповіді, у журнал іде один запис `error` «Error reason outside the catalog removed from the response» з маршрутом, транспортом, кодом і (обрізаним) значенням. У режимі `normal` 500 через невідомий `reason` не буває.

Режими: `normal` (робота сервера: прибрати й записати в журнал) і `strict` (`guardErrorReason` кидає `UnknownErrorReasonError` з назвою маршруту й коду і записує порушення). Виходи ловлять цей виняток через `guardErrorReasonAtExit`: запит усе одно завершується — HTTP `500 internal_error`, WS — конверт `internal_error`, а виняток іде в журнал; запит ніколи не зависає. Setup-файл [`strict-error-reasons.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/test-support/strict-error-reasons.ts) вмикає `strict` для всіх наборів Vitest (unit, PG, Redis), і після кожного тесту валить той, що лишив записане порушення, хоч би що він перевіряв у відповіді; тест самого режиму `strict` забирає свої порушення через `takeErrorReasonViolations()`; тести штатної поведінки перемикаються явно: `withErrorReasonMode('normal', ...)`. Межу перевіряє [`error-reason-exits.transport.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/http/error-reason-exits.transport.spec.ts) на справжньому сервері uWebSockets.js.

## Як додати код

1. Додайте значення в потрібну групу `ErrorReason` з коментарем (статус і коли).
2. Додайте рядок у таблицю нижче на обох мовах: тест [`error-reasons-doc.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/errors/error-reasons-doc.spec.ts) звіряє її з каталогом.
3. Додайте тексти `errors.reason.<code>` у `packages/frontend/src/locales/{en,uk,pl}.ts`: `en` перевіряється типом (`satisfies ErrorReasonTexts`), решта — спекою [`error-text.spec.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/error-text.spec.ts).

Фронтенд бере текст через [`errorText(t, answer)`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/error-text.ts): текст `reason`, якщо код є в каталозі цієї збірки; інакше текст `errors.code.<ErrorCode>`; інакше загальний. Код від новішого бекенду не ламає інтерфейс.

## Таблиця кодів

| `reason`                     | Група           | Статус і `code`           | Коли                                                  |
| ---------------------------- | --------------- | ------------------------- | ----------------------------------------------------- |
| `origin_mismatch`            | `csrf`          | 403 `csrf_invalid`        | Origin/Referer не з дозволених                        |
| `token_mismatch`             | `csrf`          | 403 `csrf_invalid`        | CSRF-токен не збігся; клієнт бере свіжий і повторює   |
| `fetch_site_cross_site`      | `csrf`          | 403 `csrf_invalid`        | `Sec-Fetch-Site: cross-site`                          |
| `fetch_site_invalid`         | `csrf`          | 403 `csrf_invalid`        | невідоме значення `Sec-Fetch-Site`                    |
| `session_revoked`            | `session`       | 401 `unauthorized`        | токен сесії змінився після допуску запиту             |
| `session_expired`            | `session`       | WS 401 `unauthorized`     | сесії WS-з'єднання більше немає                       |
| `current_session`            | `session`       | 409 `conflict`            | DELETE /account/sessions/:id для поточної сесії       |
| `logout_retry`               | `session`       | 503 `service_unavailable` | запис сесії ще не видалено; вихід повторюється        |
| `rate_limit_exceeded`        | `rateLimit`     | 429 `rate_limited`        | вичерпано ліміт IP, маршруту чи з'єднання             |
| `rate_limit_check_failed`    | `rateLimit`     | 503 `service_unavailable` | лімітер недоступний                                   |
| `resend_cooldown_active`     | `rateLimit`     | 429 `rate_limited`        | SMS-код надіслано щойно; `Retry-After`                |
| `too_many_attempts`          | `rateLimit`     | 429 `rate_limited`        | вичерпано поштовий ліміт адреси чи акаунта            |
| `token_required`             | `token`         | 400 `bad_request`         | посилання без токена                                  |
| `invalid_token`              | `token`         | 400 `bad_request`         | токена не існує                                       |
| `expired_token`              | `token`         | 400 `bad_request`         | термін дії токена минув                               |
| `used_token`                 | `token`         | 400 `bad_request`         | токен уже використано                                 |
| `passwords_mismatch`         | `credentials`   | 400 `bad_request`         | два нові паролі різні                                 |
| `invalid_password`           | `credentials`   | 400 `bad_request`         | неправильний пароль підтвердження посилання           |
| `password_required`          | `credentials`   | 403 `forbidden`           | посилання акаунта з паролем потребує пароля           |
| `current_password_required`  | `credentials`   | 400 `bad_request`         | step-up потребує поточного пароля                     |
| `current_password_incorrect` | `credentials`   | 400 `bad_request`         | поточний пароль неправильний                          |
| `proof_unavailable`          | `credentials`   | 400 `bad_request`         | жоден із запитаних доказів недоступний                |
| `email_changed`              | `credentials`   | 409 `conflict`            | адреса акаунта змінилася після листа                  |
| `email_link_wrong_session`   | `credentials`   | 403 `forbidden`           | посилання відкрито в іншій сесії                      |
| `no_pending_email`           | `credentials`   | 400 `bad_request`         | немає адреси для підтвердження                        |
| `reauth_required`            | `mfa`           | 403 `forbidden`           | потрібен свіжий доказ; `details.proofs`               |
| `sign_in_again_required`     | `mfa`           | 403 `forbidden`           | жоден доказ не підходить; увійти знову                |
| `mfa_required`               | `mfa`           | 403 `forbidden`           | роль персоналу без потрібного фактора                 |
| `mfa_session_required`       | `mfa`           | 403 `forbidden`           | сесія персоналу не відповідає вимозі MFA              |
| `invalid_code`               | `mfa`           | 401 `unauthorized`        | неправильний код чи assertion                         |
| `mfa_ticket_invalid`         | `mfa`           | 401 `unauthorized`        | квиток другого кроку зник чи вичерпаний               |
| `mfa_ticket_used`            | `mfa`           | 401 `unauthorized`        | інший запит цього квитка завершив вхід                |
| `mfa_attempt_expired`        | `mfa`           | 401 `unauthorized`        | спроба довша за резервацію; той самий код ще раз      |
| `mfa_completion_pending`     | `mfa`           | 503 `service_unavailable` | вхід підтверджено, але не завершено                   |
| `recovery_session`           | `mfa`           | 403 `forbidden`           | сесія відновлення на недозволеному маршруті           |
| `recovery_contact_required`  | `mfa`           | 409 `conflict`            | спершу потрібна підтверджена пошта (чи телефон)       |
| `mfa_required_for_role`      | `mfa`           | 409 `conflict`            | роль персоналу зберігає останній фактор               |
| `mfa_not_enrolled`           | `mfa`           | 409 `conflict`            | роль персоналу лише для акаунта з фактором            |
| `last_sign_in_method`        | `mfa`           | 409 `conflict`            | акаунт лишився б без способу входу                    |
| `enrollment_not_found`       | `mfa`           | 400 `bad_request`         | налаштування TOTP/passkey не знайдено                 |
| `enrollment_used`            | `mfa`           | 409 `conflict`            | реєстрацію passkey завершено іншим ключем             |
| `passkey_exists`             | `mfa`           | 409 `conflict`            | ключ уже зареєстровано                                |
| `passkey_limit`              | `mfa`           | 409 `conflict`            | максимум passkey                                      |
| `oauth_link_revoked`         | `oauth`         | 400 `bad_request`         | спосіб входу видалено з акаунта                       |
| `oauth_link_wrong_session`   | `oauth`         | 403 `forbidden`           | посилання відкрито в іншій сесії                      |
| `oauth_already_linked`       | `oauth`         | 409 `conflict`            | акаунт провайдера прив'язано до іншого користувача    |
| `oauth_cross_site_start`     | `oauth`         | 403 `forbidden`           | інший сайт почав вхід                                 |
| `unknown_time_zone`          | `account`       | 400 `bad_request`         | невідомий IANA-пояс                                   |
| `invalid_user_id`            | `admin`         | 400 `bad_request`         | некоректний id користувача                            |
| `last_admin`                 | `admin`         | 409 `conflict`            | не лишилося б адміністратора                          |
| `identity_unverified`        | `admin`         | 409 `conflict`            | роль персоналу потребує підтвердженої пошти           |
| `invalid_cursor`             | `query`         | 400 `bad_request`         | курсор зіпсований, з іншого списку чи старого формату |
| `invalid_range`              | `query`         | 400 `bad_request`         | `from` не раніше за `to`                              |
| `invalid_up_to`              | `query`         | 400 `bad_request`         | `upTo` не є id сповіщення                             |
| `stale_revision`             | `record`        | 409 `conflict`            | `revision` застаріла: запис змінили після читання     |
| `channel_locked`             | `notifications` | 400 `bad_request`         | канал увімкнено примусово                             |
| `channel_unavailable`        | `notifications` | 400 `bad_request`         | канал не пропонується для категорії                   |
| `push_endpoint_not_allowed`  | `push`          | 400 `bad_request`         | push-сервіс не в allow-list                           |
| `push_endpoint_too_long`     | `push`          | 400 `bad_request`         | endpoint довший, ніж зберігається                     |
| `push_subscription_limit`    | `push`          | 409 `conflict`            | максимум push-підписок                                |
| `support_rate_limited`       | `support`       | 429 `rate_limited`        | вичерпано ліміт повідомлень                           |
| `support_busy`               | `support`       | 429 `rate_limited`        | відповідь на попереднє повідомлення ще пишеться       |
| `support_budget_exceeded`    | `support`       | 429 `rate_limited`        | вичерпано денний бюджет AI                            |
