---
sidebar:
    group: backend
    order: 190
---

# Social login

A user can sign in with a social network account instead of a password. The backend supports four providers: **Google**, **Facebook**, **GitHub** and **GitLab**. The OAuth 2.0 protocol is implemented by the [`arctic`](https://arcticjs.dev/) library. Code: [`config/oauth.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/oauth.ts), [`oauth-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-service.ts), [`oauth-controller.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-controller.ts).

::: info A module
OAuth is the `oauth` [module](/en/backend/modules) ([`modules/oauth/module.json`](https://github.com/Blazheiko/vibe-template/blob/main/modules/oauth/module.json)): a project made with `PROFILE=full` has it, one made with `PROFILE=base` does not, and [`pnpm template:add oauth`](/en/guide/template-add) adds it later. Its tables (`oauth_accounts`, `oauth_link_verifications`) are in [`database/modules/oauth.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/database/modules/oauth.ts) and made by the module's migration. What it adds to the base goes through the [ports](/en/backend/architecture#modules-app-modules) (`app/modules/oauth/ports.ts`): its links are ways into an account (counted when a factor or a link is removed, listed in the password reset notice), a claim of an unverified account removes them with their pending link verifications, and the MFA second step writes the link a sign-in decided. Without the module: no provider buttons, no `/auth/oauth/*` and `/auth/sign-in-methods` routes, no "Sign-in methods" section on the account page.
:::

::: info Buttons in the frontend
The frontend shows buttons **only for configured** providers: the [`SocialAuthButtons.vue`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/components/SocialAuthButtons.vue) component loads the list once from `GET /api/auth/oauth/providers`. If no provider is configured, the "or sign in with" block is not shown at all.
:::

## How it works

The routes are declared in [`features/oauth/routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/routes.ts), in two groups with the `auth/oauth` prefix: a public one and an `authenticatedGroup` for `POST /api/auth/oauth/email/resend`. Both have the `session_web` and `csrf_guard` middleware (CSRF is not checked on `GET`, so redirects from the provider go through) and a rate limit of 20 requests per minute per IP for each route.

| Route                                    | What it does                                                                                                                                                                                                                                                     |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/auth/oauth/providers`          | list of configured providers: `{ status: 'ok', providers: ['google', …] }`; no login required                                                                                                                                                                    |
| `GET /api/auth/oauth/:provider/redirect` | generates `state` and a PKCE `codeVerifier` (Google, GitHub, GitLab; Facebook has no PKCE), stores them in the session with the provider's name, `302` to the provider page; a navigation from another site (`Sec-Fetch-Site: cross-site`) is refused with `403` |
| `GET /api/auth/oauth/:provider/callback` | the provider sends the user back here with `code` and `state`; the backend logs them in and sends a `302` to the frontend                                                                                                                                        |

```mermaid
sequenceDiagram
    participant B as Browser
    participant API as Backend
    participant P as Provider (Google…)
    B->>API: GET /api/auth/oauth/google/redirect
    API->>API: state, codeVerifier → session
    API-->>B: 302 → accounts.google.com?...&state=...
    B->>P: user grants access
    P-->>B: 302 → /api/auth/oauth/google/callback?code=...&state=...
    B->>API: GET callback (with session cookie)
    API->>API: compare state with the session
    API->>P: exchange code for access token
    API->>P: fetch profile (id, email, name, avatar)
    API->>API: find or create user, auth.login()
    API-->>B: 302 → OAUTH_FRONTEND_SUCCESS_URL
```

First the controller compares the `state` from the query with the stored one in constant time (`safeEqual`, feat-123). A mismatch is an `OAuth state mismatch` redirect **without** consuming: a navigation that another site makes to the callback with a forged `state` (SameSite=Lax sends the cookie on navigation) does not break a login that is already in progress. Only then, before doing anything on behalf of the callback, the controller compares the provider of the URL with the `oauthProvider` stored with the `state` (feat-200: a `state` issued for one provider is not accepted on the callback of another; a mismatch is the same `OAuth state mismatch`, with nothing consumed) and **consumes** `oauthState`, `oauthCodeVerifier` and `oauthProvider` with a single atomic `consumeSessionData` operation ([`redis-session-storage.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/session/redis-session-storage.ts), feat-119/120). It removes them only if the stored record still holds the **same** `state` that this request read (compare-and-set; after a conflict the check is repeated on the fresh record). There are three possible outcomes:

- **no session** (logout in another tab after the read) → redirect to the `session_revoked` error, `handleCallback` is not called: no accounts, no emails, no new session;
- **`state` is already different**: another callback consumed the same `state` (a double request), or a new OAuth start wrote its own → redirect to the `OAuth state was already used or replaced` error; the new `state` stays in place;
- **consumed** → only this callback proceeds.

If Redis does not respond, that is also an error redirect without a login. A narrower window remains: a logout that arrives after `state` has been consumed but before the login does not cancel the login the user has just completed with the provider.

What happens in the callback ([`oauthService.handleCallback`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-service.ts)):

1. **`state` check.** The value from the query is compared in constant time with what was stored in the session at the redirect step ([`safeEqual`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/helpers/safe-equal.ts)). A mismatch is `OAuth state mismatch`: this rejects a forged callback (CSRF on login). By this point `oauthState` and `oauthCodeVerifier` have already been consumed (see above).
2. **Exchange `code` for tokens** through `arctic` and request the profile from the provider API. The `code` exchange and the profile request are limited to 10 s (`OAUTH_PROVIDER_TIMEOUT_MS`, feat-125, feat-130; `arctic` sends the exchange with its own `fetch` without a signal, so the deadline is applied from outside: the callback stops waiting, and the request itself ends with an undici timeout): a provider that hangs makes the login fail with an error instead of holding the callback (and the browser) until the HTTP client timeout, about 300 s. The access token is used **once**, for this request, and is not stored afterwards (see [below](#what-is-stored)). Facebook receives the token in the `Authorization: Bearer` header rather than in the query string: in a URL it ends up in proxy and CDN logs and in `Referer`. A profile API response with a non-`2xx` code (expired token, rate limit, failure) is an error, not a profile: `fetchJson` throws, and the login ends with `Failed to exchange authorization code` (feat-108). A GitHub address list that is not an array is read as "no verified address".
3. **The identifier is required.** An empty or non-string/non-numeric profile `id` is rejected before any lookup (`Could not retrieve account id from provider`, feat-108): the account is looked up by `(provider, provider_user_id)`, and an empty `id` would become one shared account for everyone whose profile the provider did not return.
4. **Email is required.** If the provider did not return an email, the login does not happen (`Could not retrieve email from provider`). The email is lowercased. Together with the email, the backend determines whether the provider is the **owner of the mailbox** (`emailTrust`, see [below](#trust-in-the-address)).
5. **User lookup** (see the table in [Linking by email](#linking-by-email)):
    - there is a record in `oauth_accounts` with this provider and the user's id at the provider → login. The link and `session_token` are read **again under a lock on the user row** (`FOR UPDATE`): if a claim has just deleted the link, the login is rejected with the reason `oauth_link_revoked`;
    - otherwise, if there is a user with this email → linking (Google mailbox owner) or an email with a confirmation link (everyone else);
    - otherwise a new user is created without a password (`password: null`) with the name and avatar from the profile. The user and their first link are created in **one transaction**: if a parallel callback for the same identity committed first, the unique `provider` + `provider_user_id` pair rolls back this transaction together with the user, and the decision is made again, now based on the winner's link (login to the same account). No extra user is left behind.
6. **Login.** `auth.login(...)` is called, the same function as for password login (see [Authentication](/en/backend/auth#signing-in-and-out-in-code)): a new session, a new cookie. The user receives a "new login" push.
7. **Redirect to the frontend**, always with status `302`: success is `OAUTH_FRONTEND_SUCCESS_URL` (`/?oauth=success`); a link waiting for email confirmation is `OAUTH_FRONTEND_LINK_PENDING_URL` (`/?oauth=link_pending`, the login did **not** happen); an account with a second factor is `OAUTH_FRONTEND_MFA_URL` (`/login?mfa=required`) with `methods=` appended (for example `webauthn,totp,recovery_code`), and only the [second step](/en/backend/mfa#the-second-sign-in-step) creates the session (`secondStepUrl` in [`oauth-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-service.ts)); an error is `OAUTH_FRONTEND_ERROR_URL` (`/?error=oauth_failed`). `reason=` is appended to the error URL for `oauth_link_revoked`, `email_changed`, `oauth_already_linked` and `too_many_attempts`; all other errors get a generic message.

**Where the user lands after signing in.** The router guard sends an anonymous visitor of a protected page to `/login?redirect=<path>`. After a form sign-in the frontend goes to that path ([`useCompleteSignIn.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/composables/useCompleteSignIn.ts)), not to `/account`. An OAuth sign-in leaves the application and comes back to `/?oauth=success`, so a click on a provider button puts the path into the tab's `sessionStorage` ([`post-sign-in-target.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/post-sign-in-target.ts)), and it is taken from there once after the return. In both cases only a path inside the application is accepted ([`safe-redirect.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/safe-redirect.ts): it starts with a single `/`, has no `\` and no control characters); the stored value is checked again when read and is good for 10 minutes. Without `redirect` and a stored target a sign-in leads to the Dashboard (`/dashboard`). After the return to `/?oauth=success` only the application's initialization picks the target ([`resolveSignedInTarget`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/navigation-target.ts)): a safe `redirect`, then the stored target, then `/dashboard`; the sign-in page only clears the query. Confirming a link from the email finishes the sign-in the same way: the stored target or `/dashboard`. A recovery session always opens `/account`.

## What is stored

The `oauth_accounts` table holds `provider`, `provider_user_id`, `provider_email`, `provider_name`, `provider_avatar` and the creation/update time. The `provider` + `provider_user_id` pair is unique. The name of a new account (`users.name`, 100 characters) is the name from the provider's profile cut to the length of the column; in `oauth_accounts.provider_name` it is cut to 255 characters (feat-200). The profile picture is stored only as an `https://` URL of at most 500 characters; anything else (a longer address, `http://`, a relative path) becomes `null`: a value that was too long used to fail the INSERT, and with it every sign-in of that person. When `users.avatar` holds the provider's picture URL rather than a storage key, replacing or deleting the avatar makes no storage request for that value. **Provider tokens (`access_token`, `refresh_token`) are not stored**: no code ever read them, and a plain-text token in the DB is a risk with no benefit (a leaked backup or dump gives access to accounts at the providers). There are no such columns: the module migration does not create them (the historical `drop_oauth_tokens` migration that dropped them left the chain in feat-406, ADR 0008 addendum).

If you need access to the provider API on behalf of the user (offline), the tokens must be stored **encrypted** with a key separate from `APP_KEY`, and only when there is code that reads them.

### What ends up in the logs

The email and name from the profile are personal data. The OAuth login log contains the provider and a **masked** email (`u***r@e*****e.com`, `maskEmailForLogs`), without the name, without the id at the provider and without tokens. The redirect to the provider (`GET /auth/oauth/:provider/redirect`) logs only the provider's name: the authorization URL carries the single-use `state` and the PKCE challenge, so it stays out of the log.

## Linking by email

Protection against account pre-hijacking ([plan](https://github.com/Blazheiko/vibe-template/blob/history-2026-12/docs/plan/archive/oauth-pre-hijack-plan.md)): an attacker creates an account with the victim's address in advance (with a password, via Facebook, with a linked phone) and waits for the victim to sign in through OAuth. That is why linking by email and the `users.email` value itself rely only on **proof of mailbox ownership**.

### Trust in the address

| Provider | `emailTrust`                                                                                                                                                                                                                                                                                                   |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Google   | `authoritative` only for `@gmail.com` / `@googlemail.com` with `verified_email: true` or for Google Workspace (`hd` equals the address domain) with `verified_email: true` ([Google documentation](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)); otherwise `unverified`      |
| GitHub   | `unverified`; the address is taken from `/user/emails` (primary and verified) only as an address to send an email to                                                                                                                                                                                           |
| GitLab   | `unverified`; the address comes only from OpenID Connect `/oauth/userinfo` and only with `email_verified: true`; without it there is no address and the sign-in ends with "Could not retrieve email from provider" (feat-200: the address of `/api/v4/user`, not marked as verified, used to be taken instead) |
| Facebook | `unverified`: the Graph API has no "email verified" flag                                                                                                                                                                                                                                                       |

### What happens

| Situation                                           | Google `authoritative`                        | Everyone else (`unverified`)                                                                                                                                                                            |
| --------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A user with this email exists, address verified     | linking and login                             | **no login**: a "link provider" email goes to the account address, redirect to `link_pending`                                                                                                           |
| A user with this email exists, address not verified | **claim** (see below), linking and login      | same email; confirmation performs the claim                                                                                                                                                             |
| No such user                                        | new user with `email` and `email_verified_at` | new user with **`email = null`**; the address stays in `oauth_accounts.provider_email`, and the first-address confirmation email goes there (`email_link_verifications`); the login happens immediately |

- **The "link provider" email** (`oauth_link_verifications`, TTL 30 min) works only in the browser session where the login started: the token stores a hash of the session id, and confirmation compares it with the hash of the current session in constant time ([`safeEqual`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/vendor/utils/helpers/safe-equal.ts)). The link leads to the frontend `/oauth/link/confirm?token=…`, which calls `POST /api/auth/oauth/link/confirm` with `{ token }`. Opened in another browser, it gives `403 oauth_link_wrong_session`, and the token stays valid. If the account address changed after sending, `409 email_changed`; if this identity is already linked, `409 oauth_already_linked`. A pending link for one provider does not cancel a pending link for another. The token and the email are written in one transaction: the email is the job `oauth.verify-link` of the `oauth` module in the [queue](/en/backend/mail#mails-through-the-queue) (the `queue-jobs` slot, [`queue-jobs.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/oauth/queue-jobs.ts)), sent by the worker only while the token is valid; an SMTP failure no longer decides the callback's answer, and with the mail off the callback answers the configuration error without issuing a token.
- **The "sign-in method added" notice** (feat-198, [`sign-in-method-notice.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/sign-in-method-notice.ts)). A linked identity signs in to the account after a password change or reset and after "log out everywhere" too, so a link to an account that is already verified (a confirmed link or an authoritative Google) is announced on its own, not as an ordinary "new sign-in": the `sign_in_method_added` push and an email to the account's address with the provider's name. The provider's profile name is quoted only when it does not look like an address or a link and has no control characters (`mailSafeDisplayName`); otherwise the email says just "a GitHub account". After the link is committed the email is enqueued as `email.notice` (no dedupe: a second identity of the same provider gets its own notice) before the sign-in goes on: a failure to enqueue or to push is only logged, and the notice goes out even if the session after the link could not be created. A claim is announced as `account_claimed`, without this email.
- **Email limits.** Every path that sends an address confirmation email (the "link provider" email, the first email of a new OAuth user and its `resend`) charges the same budgets as [email linking from the account page](/en/backend/security) before issuing a token and sending: `linkEmailTarget` (address), `linkEmailUser` and `linkEmailUserCooldown` (account). When a budget is exhausted: the callback redirects with `reason=too_many_attempts`, without a token and without cancelling the owner's pending link; `resend` returns `429 rate_limited` with `reason: too_many_attempts` (feat-134); the first email is simply not sent (the login stays). The general OAuth route limit per IP does not replace this: an attacker with many IPs cannot flood the victim's mailbox or cancel their link again and again.
- **The first address** of a new user is confirmed by the `/verify-email` link only from this account's session (`403 email_link_wrong_session` otherwise), so a click by the victim on an email the attacker initiated does nothing. To resend the email: `POST /api/auth/oauth/email/resend` (a logged-in user without an email; the address is taken from `provider_email`, there is no need to enter it).
- **Claim** is the first proof of mailbox ownership on an account with an unverified email (authoritative Google, a confirmed link, [password reset by email](/en/backend/auth)). In one transaction under a row lock: the address is checked again, `email_verified_at` is set, the password and phone are cleared, all OAuth links and push subscriptions are deleted, all pending tokens and SMS challenges are invalidated, `session_token` is rotated (old sessions are revoked, ADR 0002). The account data stays.

::: warning Already deployed copies of the template
Records created before this change are not checked against the new rules: GitHub/GitLab users have `email_verified_at` based on the provider response, Facebook users have an unverified `email`, and already linked identities simply sign in. Resetting `email_verified_at` by itself does **not** remove an existing attacker link: it is removed by the claim, when the owner signs in through authoritative Google or resets the password. The queries below only **flag candidates** for manual review; they do not prove an attack:

```sql
-- non-Google provider links created before the address was verified
SELECT u.id, u.email, o.provider, o.created_at, u.email_verified_at
FROM oauth_accounts o JOIN users u ON u.id = o.user_id
WHERE o.provider <> 'google' AND (u.email_verified_at IS NULL OR o.created_at < u.email_verified_at);
```

For a confirmed candidate: delete the suspicious link, reset `email_verified_at`, rotate `session_token`, notify the owner and advise them to reset the password.
:::

## Managing sign-in methods

A linked identity signs in to the account whatever happens to the password: neither a password change, nor a reset, nor "log out everywhere" removes it. So the owner sees the links and can remove one (feat-199, [`sign-in-methods-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/sign-in-methods-service.ts)); on the frontend this is the "Sign-in methods" block on the account page.

| Route                                   | What it does                                                                                                                  |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/auth/sign-in-methods`         | the account's links: `id`, `provider`, `name` (the profile name, only when it is safe to show), `linkedAt`; and `hasPassword` |
| `POST /api/auth/sign-in-methods/unlink` | removes the link `{ id }`                                                                                                     |

Both routes are in a group of their own in [`features/oauth/routes.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/routes.ts) with the middleware and the limit of the `auth` web group (`session_web`, `csrf_guard`, `auth_guard`; 10 requests per minute per route). Unlinking checks:

- **Who is asking** (feat-245). The step-up matrix ([two-step sign-in](./mfa#step-up)): an account without MFA gives a fresh password (`POST /api/auth/reauth`), an account without a password a social sign-in within the last 10 minutes, an account with MFA a fresh TOTP code. Otherwise `403` with `reason: reauth_required` and the proofs in `details.proofs` (or `sign_in_again_required`).
- **Whose link it is.** The link is looked up among this user's links; another account's `id` gives `404`, like one that does not exist.
- **Whether it is the last one.** An account without a password cannot remove its last link: `409` with `reason: last_sign_in_method`. The decision is made on the user row under a lock (`FOR UPDATE`), so two requests at once cannot remove both links. A phone or an email without a password does not count as a way to sign in: set a password first.
- **Whether the session is still valid.** A revoked session (`users.session_token` is already different) or a deleted session record gets `401`.

After a link is removed the owner gets the `sign_in_method_removed` push.

**A password reset** does not remove links. The answer of `reset-password` and `reset-phone/complete` carries `signInMethods`, the providers still linked; the page after the reset shows them. The account's address gets a "password was reset" email with the same list and a link to the account page ([`password-reset-notice-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/auth/password-reset-notice-service.ts)). The email is sent without waiting; its failure does not undo the reset.

## What you need to make it work

### 1. Register the application with the provider

In each provider's developer console, create an OAuth application and get a **Client ID** and **Client Secret**.

| Provider | Where to create it                                                                                              | Scopes the backend requests             |
| -------- | --------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Google   | [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials), type "Web application" | `openid`, `profile`, `email` (+ PKCE)   |
| Facebook | [Meta for Developers](https://developers.facebook.com/apps/), product "Facebook Login"                          | `email`, `public_profile`               |
| GitHub   | [GitHub → Settings → Developer settings → OAuth Apps](https://github.com/settings/developers)                   | `user:email` (+ PKCE)                   |
| GitLab   | [GitLab → Preferences → Applications](https://gitlab.com/-/user_settings/applications)                          | `openid`, `email`, `read_user` (+ PKCE) |

GitLab is connected to `https://gitlab.com`. For a self-hosted GitLab instance, change the addresses in the constants `GITLAB_AUTHORIZATION_ENDPOINT`, `GITLAB_TOKEN_ENDPOINT` and in `fetchGitLabUserInfo()` ([`oauth-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-service.ts)).

::: warning GitLab: enable the `openid` and `email` scopes
The backend requests `openid`, `email` and `read_user` from GitLab: GitLab exposes the email verification flag (`email_verified`) only through OpenID Connect. In the GitLab OAuth application settings (**Preferences → Applications** → your application) all three scopes must be checked.

If the application was created earlier with only `read_user`, **update it before deploying this version**: otherwise GitLab will reject authorization with an `invalid_scope` error, and GitLab login will stop working. Details: [GitLab as an OpenID Connect provider](https://docs.gitlab.com/integration/openid_connect_provider/).
:::

### 2. Set the Redirect URI

In the provider's application settings, add an **Authorized redirect URI**. It must lead to the backend callback and **exactly** match what is in `.env`:

```text
https://app.example.com/api/auth/oauth/<provider>/callback
```

The provider will send the browser back to exactly this address, and the browser must send the cookie of the session created at the redirect step. So the domain in the Redirect URI is the one on which the user opened the application.

::: tip Local development
In dev the frontend runs on `http://localhost:5173`, and Vite proxies `/api` to the backend. Specify the Redirect URI through the frontend port: `http://localhost:5173/api/auth/oauth/google/callback`. If you specify `:3000`, the session cookie from `:5173` will not reach it and the login will end with `Missing OAuth parameters`. Google and GitHub allow `http://localhost`; Facebook requires HTTPS for everything except `localhost`.
:::

### 3. Fill in `.env`

```bash
GOOGLE_CLIENT_ID=<client-id>
GOOGLE_CLIENT_SECRET=<client-secret>
GOOGLE_REDIRECT_URI=http://localhost:5173/api/auth/oauth/google/callback

# where to send the user after login (optional)
OAUTH_FRONTEND_SUCCESS_URL=/?oauth=success
OAUTH_FRONTEND_ERROR_URL=/?error=oauth_failed
```

The same goes for `FACEBOOK_*`, `GITHUB_*` and `GITLAB_*`. The full list of variables is in [Configuration → OAuth](/en/backend/configuration#oauth). The Client Secret is a secret: do not commit it.

Restart the backend and open `http://localhost:5173/api/auth/oauth/google/redirect`: you should be redirected to the Google sign-in page.

::: info Unconfigured provider
The three variables of a provider are one [group](/en/backend/configuration#empty-values) (`readOAuthConfig` in [`config/oauth.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/oauth.ts)):

- **all three set** (`*_CLIENT_ID`, `*_CLIENT_SECRET`, `*_REDIRECT_URI`): the provider is on;
- **none set**: the provider is off. It is not in `GET /api/auth/oauth/providers`, so there is no button for it, and going directly to `/api/auth/oauth/<provider>/redirect` returns `404 Provider not configured`;
- **only some set**: the server does not start, `Invalid OAuth configuration: OAuth provider <name> is partly configured: …` (the check of the module, [`app/modules/oauth/config.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/modules/oauth/config.ts)).
  :::

### Common errors

All callback errors lead to `OAUTH_FRONTEND_ERROR_URL` (status `302`); the cause is visible in the backend logs (`oauth callback failed`).

| Log message                           | Cause                                                                                                                                                                                                                       |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Missing OAuth parameters`            | the callback has no `code`/`state`, the session has no `oauthState` (different domain, different browser, session expired, the user cancelled the login), or a provider with PKCE has no `oauthCodeVerifier`                |
| `OAuth state mismatch`                | `state` did not match: an old link or a callback from someone else's session                                                                                                                                                |
| `OAuth code exchange failed`          | wrong Client Secret, Redirect URI does not match the registered one, `code` already used                                                                                                                                    |
| `oauth provider returned empty email` | the user did not grant access to the email or has no verified address                                                                                                                                                       |
| `oauth link mail enqueued`            | a user with this email already exists and the provider is not the mailbox owner: a link confirmation email went to the account address, the frontend gets `?oauth=link_pending` (see [Linking by email](#linking-by-email)) |
| `Provider not configured: <name>`     | none of the three variables `*_CLIENT_ID`, `*_CLIENT_SECRET`, `*_REDIRECT_URI` is set for the provider (a partly configured provider stops the server from starting)                                                        |
| `Unsupported provider: <name>`        | the URL has a provider that is not in `SUPPORTED_PROVIDERS`                                                                                                                                                                 |

## How to add a new provider

Below is an example for **Discord**. `arctic` supports more than 50 providers ([list](https://arcticjs.dev/)), and the steps are the same for each. Four files change: the shared type in `shared`, the config [`config/oauth.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/oauth.ts), the service [`oauth-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-service.ts) and the frontend button. The routes need no change: `:provider` in the URL already accepts any name, and the service refuses an unknown one. After steps 1–4, `pnpm --filter backend typecheck` and `pnpm --filter frontend typecheck` pass.

### 1. Provider type

Start with the shared type: the backend and the frontend depend on it. Add `'discord'` to `OAuthProviderSchema` in [`shared/src/responses/oauth-controller.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/shared/src/responses/oauth-controller.ts):

```ts
export const OAuthProviderSchema = type.enumerated(
    'google',
    'facebook',
    'github',
    'gitlab',
    'discord',
)
```

Then `GET /api/auth/oauth/providers` can return `discord`, and the "sign-in method added / removed" notifications accept it as `provider`.

### 2. Config and environment variables

Four places in [`config/oauth.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/config/oauth.ts):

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

`provider('discord')` reads `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET` and `DISCORD_REDIRECT_URI` as one group: all three means on, none means off, some means the server does not start (see [Unconfigured provider](#_3-fill-in-env)). The `'disable'` semantics is required for the variables of a group: any other throws while the config loads.

Add these three variables to `packages/backend/.env.optional.example`, to `env.variables` of the module manifest [`modules/oauth/module.json`](https://github.com/Blazheiko/vibe-template/blob/main/modules/oauth/module.json) and to the table on the [Configuration](/en/backend/configuration#oauth) page.

### 3. Service

In [`oauth-service.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/features/oauth/oauth-service.ts) add the `Discord` class to the import from `arctic`, the name to `SUPPORTED_PROVIDERS` (it is typed `satisfies readonly OAuthProvider[]`, so it does not compile without step 1), a client factory and the profile read:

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

// user profile → OAuthUserInfo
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
        // Discord's `verified` says the address was checked once, not that the mailbox is
        // theirs: a mailed link confirms the address.
        emailTrust: 'unverified',
    }
}
```

`fetchJsonObject` already bounds the request by `OAUTH_PROVIDER_TIMEOUT_MS` and turns an answer outside `2xx` or a non-object into a failed sign-in. The `emailTrust` field is required: it decides whether the login can be linked to an existing user with the same email right away, or only through a confirmation email (see [Linking by email](#linking-by-email)). Set `authoritative` only when the provider itself owns the mailbox (like Google for Gmail and Workspace); an "email verified" flag is not enough for that, so for the rest use `unverified`, as for GitHub, GitLab and Facebook.

In `getAuthorizationUrl` add a branch before GitLab (it comes last as the "else"):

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

In `handleCallback`, a code exchange branch before GitLab; as for the other providers, the exchange is wrapped in `withinProviderDeadline` so that a hung provider does not hold the request:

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

**PKCE.** `handleCallback` requires a stored `codeVerifier` for every provider except `facebook` (otherwise `Missing OAuth parameters`), so a new provider must send PKCE: generate a `codeVerifier` with `generateCodeVerifier()` and return it from `getAuthorizationUrl`; the controller stores it in the session. The signatures of `createAuthorizationURL` and `validateAuthorizationCode` differ between the `arctic` classes: Google requires a verifier, Facebook takes none, Discord takes a verifier or `null`. For GitHub and GitLab the ready-made `arctic` classes do not send PKCE, so the service uses the generic `OAuth2Client` of the same library (`createAuthorizationURLWithPKCE`, `validateAuthorizationCode` with the verifier). A provider without PKCE also needs a change to the `provider !== 'facebook'` check in `handleCallback`. See the provider's page in the `arctic` documentation.

The shared code does the rest: finding or creating the user, a row in `oauth_accounts` with `provider = 'discord'`, `auth.login` and the redirect. The `provider` column is 50 characters long, so no DB migration is needed.

### 4. Frontend and names

In [`SocialAuthButtons.vue`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/components/SocialAuthButtons.vue) add the name to `LABELS` (without it `pnpm --filter frontend typecheck` fails, because `LABELS` has the type `Record<OAuthProvider, string>`) and an icon if you like:

```ts
const LABELS: Record<OAuthProvider, string> = {
    google: 'Google',
    // ...
    discord: 'Discord',
}
```

Two more name maps are not checked by the type, and without an entry there people see the raw `discord`: [`oauth-provider-label.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/frontend/src/utils/oauth-provider-label.ts) (the account page, notifications) and [`oauth-provider-titles.ts`](https://github.com/Blazheiko/vibe-template/blob/main/packages/backend/src/app/shared/auth/oauth-provider-titles.ts) (backend mails).

No need to add the button separately: it appears by itself as soon as the `DISCORD_*` variables are set on the backend. The component builds the link (`/api/auth/oauth/discord/redirect`); it is a plain link, not a `fetch`, because the browser must navigate to the provider page itself.

### 5. Verification

1. Register an application in the [Discord Developer Portal](https://discord.com/developers/applications), Redirect URI `http://localhost:5173/api/auth/oauth/discord/callback`.
2. Fill in `DISCORD_*` in `.env`, restart the backend. The server starts without `Invalid OAuth configuration`.
3. Make sure `GET /api/auth/oauth/providers` returns `discord`, click the button, grant access: you are returned to `/?oauth=success` already logged in. A row with `provider = 'discord'` appears in the `oauth_accounts` table.
4. Run `pnpm --filter backend typecheck`, `pnpm --filter frontend typecheck` and `pnpm --filter backend test`.
