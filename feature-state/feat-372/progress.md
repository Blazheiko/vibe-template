# feat-372 progress

Ф3 of `docs/plan/template-simplification-plan.md`: `push-subscriptions` moved to
`app/features/push-subscriptions/` in the new route syntax. Branch
`refactor/feat-372-features-push-subscriptions` (solo mode).

## Current state

Implemented, in review.

- `app/features/push-subscriptions/`: controller, subscription / sender / statistics services,
  endpoint policy and transport (helpers), two repositories, two transformers, tests (21 files).
  `index.ts` exports `pushNotificationSenderService` (notifications) and `pushSubscriptionService`
  (auth).
- `routes.ts`: a public group for the VAPID key, then an authenticatedGroup for the other nine
  routes (same prefix, same registration order); schemas next to the routes; `testPush` keeps its
  route rate limit. Registry entry removed. Controller: nine `requireUserId` + `unauthorized()`
  blocks gone, arrow handlers `(context, userId)`.
- Found on the way: `account-claim-service` (auth) deleted the subscriptions through the
  repository directly; it now calls `pushSubscriptionService.removeAllOfUser(userId, tx)` in the
  same transaction.
- Repositories and transformers left their barrels; feature specs mock the local modules.
- `push-subscription-service.spec.ts` left the `no-conditional-expect` exceptions (4 fixed).
- Docs: the routing and http-request examples quoted the removed registry file: routing now shows
  the registry form on `account.updateProfile`, http-request shows the push route in the new form
  (uk/en); paths in repositories, transformers, web-push, adding-a-feature, http-response,
  roles-capabilities (uk/en); backend-feature skill.

## Evidence of Completion

- Baseline: dev @ fea61399 = tree of #1174 that passed `make check`.
- `make check`: exit 0. backend 4210, frontend 2020, landing 103, api-playground 129; migration
  drift none.
- `make test-pg` (PG + Redis URLs): 72 files, 731 passed, 0 skipped (incl. subscription ownership
  over HTTP, push delivery ownership, push data, logout push record). `make test-redis`: 257.
- `pnpm docs:build && pnpm docs:verify`: all checks passed (first run: one anchor slug, fixed).
- Not run: frontend e2e (no frontend change).
