# feat-323 — progress

Spec: `docs/plan/typescript-hardening-2-spec.md` (feat-323). Branch
`chore/feat-323-drizzle-domain-types` from `origin/dev` @ 361d2f2e (registry with feat-323
`in_progress`, #1037).

## State

Complete and verified; ready for `review`.

## What changed

- **`database/schema.ts`: `.$type<…>()` on the columns** (no SQL change):
    - `userPreferences.theme` / `colorTheme` → `Theme` / `ColorTheme` (`shared/enums`)
    - `notificationPreferences.category` / `channel` → `NotificationCategory` /
      `NotificationChannel` (`shared/notifications`); `notifications.kind` / `category` were
      already typed by feat-321
    - `oauthAccounts.provider`, `oauthLinkVerifications.provider` → `OAuthProvider`
      (`shared/responses`)
    - `auditEvents.action` / `targetType` → `AuditAction` / `AuditTargetType`;
      `changes` / `metadata` → `AuditJsonObject` (+ `null`, nullable column) (`shared/audit`)
    - `webauthnCredentials.deviceType` → `PasskeyDeviceType` (new in shared, see below)
    - `userOnline.connectionDurationMs` → `Milliseconds` (`shared/brand`)
    - `pushSubscriptions.deviceType` (the spec's "L234"): no CHECK, stays `string`.
- **shared:**
    - `responses/passkeys-controller.ts`: new `PASSKEY_DEVICE_TYPES = ['singleDevice',
'multiDevice']` / `PasskeyDeviceType` (the values of `@simplewebauthn`'s
      `CredentialDeviceType`); `PasskeySchema.deviceType` is `type.enumerated(...)` of it instead
      of `'string'` (the response check is stricter; the frontend only passes the type through).
    - `notifications/catalog.ts`: `NotificationPreferenceRow.category` / `channel` are the
      unions (the repository answers the typed columns).
- **Narrowing at the boundary instead of casts (the insert/filter sites the new types reached):**
    - `oauth-account-repository.ts`, `oauth-link-verification-repository.ts`: `provider`
      parameters are `OAuthProvider` (callers already held the narrowed type).
    - `mfa-ticket.ts`: `PendingOAuthLink.provider` is `OAuthProvider`; the Redis ticket guard
      checks it with `OAuthProviderSchema.allows` instead of `isString` (a ticket with a provider
      outside the catalog is refused like any other malformed ticket). This was the only insert
      that failed to compile (`mfa-sign-in.ts` `createPendingLink`): fixed by the guard, no cast.
    - `oauth-service.ts`: the local duplicate union `type OAuthProvider` is replaced by the
      shared one; `SUPPORTED_PROVIDERS ... satisfies readonly OAuthProvider[]`.
    - `webauthn-credential-repository.ts` (`NewWebAuthnCredential`), `webauthn-ceremony.ts`
      (`VerifiedRegistration`), `passkey-service.ts` (`PasskeyView`): `deviceType:
PasskeyDeviceType` (it comes from `info.credentialDeviceType`, already that union).
    - `notification-preference-repository.ts`: `upsert(category: NotificationCategory, channel:
NotificationChannel)` (the service already passed the unions).
    - `audit-events-repository.ts` `AuditEventFilters.actions` / `targetType` →
      `AuditAction[]` / `AuditTargetType`; `audit-events-query-service.ts` `actionsOf` and
      `ACCOUNT_AUDIT_ACTIONS` typed `AuditAction`.
    - `user-online-service.ts` `connectionDurationMs: Milliseconds`; `ws-coordinator.ts` builds
      it with `ms(...)` (the brand constructor of `shared/brand`).
- **Casts removed:** `audit-event-transformer.ts` — `asRecord(row.changes)` /
  `asRecord(row.metadata)` and its `value as Record<string, unknown>` (the columns are
  `AuditJsonObject | null` now). No other `string → union` cast on these columns existed in
  backend repositories, services or transformers (grep of `as Theme|ColorTheme|Notification*|
OAuthProvider|Audit*|Milliseconds|Record<string, unknown>` and of the column names).
- **Kept on purpose:** `isAuditAction(row.action)` in the transformer (comment updated):
  `audit_events.action` has no CHECK, so the runtime guard is the only fail-closed check.
  `asNotificationProvider` (provider has no CHECK either) and `isTheme` / `isColorTheme` in
  `profile-transformer.ts` are runtime guards, not casts, and stay.
- **Tests:** typed fixtures instead of strings (`passkey-storage.pg.test.ts` returns
  `NewWebAuthnCredential`; `admin-audit-events-http.pg.test.ts` `AuditAction` /
  `AuditTargetType`; `sign-in-audit.pg.test.ts` `as const` tuple; `sign-in-methods.pg.test.ts`
  `OAuthProvider`; `user-online-service.spec.ts` `ms(5)`). `audit-events-schema.pg.test.ts` sets a
  catalog action in the refused UPDATE (the trigger refuses any UPDATE, the value is irrelevant).
  `notifications.pg.test.ts` keeps the CHECK test of an unknown channel with `@ts-expect-error`
  (the type now refuses `'sms'` too).
- **Docs:** API behaviour does not change; no `documentation/` page names the passkey
  `deviceType` (only the session `deviceType`), so no page changes.

## Findings

- **No CHECK behind four of the typed columns:** `oauth_accounts.provider`,
  `oauth_link_verifications.provider`, `audit_events.action` / `target_type`,
  `webauthn_credentials.device_type` have no CHECK constraint. The spec says a CHECK should be
  built from the shared array, but the acceptance criterion (and the registry) is "no new
  migration", so none was added; the `$type` is a claim the database does not enforce. Open
  question for the coordinator: a follow-up feature adding these CHECKs (migration) would let the
  remaining runtime guards (`isAuditAction`, `asNotificationProvider`) go.
- Not in scope, left for feat-327/feat-330: `audit-event-transformer.ts` still casts
  `proof as AuditProof` / `source as AuditSystemSource` after a `typeof === 'string'` check (an
  unchecked narrowing of a metadata value); frontend `useAuditLogQuery.ts` casts to
  `AuditAction[]` / `AuditTargetType` (feat-330).

## Evidence of Completion

- **`drizzle-kit generate`** (`pnpm --filter backend db:generate`): `No schema changes, nothing
to migrate 😴`; `src/drizzle/migrations` still 22 folders, `git status` clean there.
- **Backend `tsc --noEmit`** (`tsconfig.json` and `tsconfig.tools.json`): exit 0.
- **Frontend `pnpm typecheck`** (shared `PasskeySchema` changed): exit 0.
- **shared:** `pnpm --filter shared build` ok; `pnpm --filter shared test`: tests 167, pass 167,
  fail 0.
- **ESLint** on the 23 changed files: exit 0. Prettier applied to them.
- **Vitest (backend, targeted):** `layering`, `user-online-service`, `webauthn-ceremony`,
  `webauthn-architecture`, `mfa-ticket`, `mfa-ticket-record`, `oauth-service`,
  `sign-in-methods-service`, `sign-in-method-notice`, `audit-service`, `oauth-controller`,
  `profile-transformer`: `Test Files 12 passed (12)`, `Tests 394 passed (394)`;
  `ws-registry-lifecycle`, `entity-id-inputs`: `Test Files 2 passed (2)`, `Tests 140 passed`.
- **`make check`** (coordinator, 2026-12-02, on dev @ `361d2f2e`): exit 0. lint 0 errors (3
  pre-existing frontend warnings); `check-bundle-graph: 845 modules`; `/login max 131.2 KB (uk),
budget 133.8 KB`; backend `Test Files 275 passed (275)`, `Tests 4129 passed (4129)`; frontend
  `131 / 1870`; landing `6 / 103`; api-playground `11 / 120`; shared `tests 167, fail 0`;
  scripts `tests 83, pass 83, fail 0`.
- **`make test-pg`** (`PG_TEST_URL` = local pgvector:pg16, `REDIS_TEST_URL` db 15): `Test Files
72 passed (72)`, `Tests 731 passed (731)`, 0 skipped.
- **Golden path:** types only; behaviour is covered by the existing suites above and by
  `make test-pg` (no behaviour change expected).

## Notes for Next Session

- None: the next step is review and merge. Follow-up idea (not registered): CHECKs for the five
  unchecked columns (see Findings).
