# feat-496 — Docs: auth, sessions, WebSocket, security accurate

## Goal

Plan section "feat-496" of `docs/plan/documentation-accuracy-plan.md`: fix backend/auth, account, oauth, mfa,
security, audit-log, web-push-notification, websocket, reference/roles-capabilities, guide/csrf and the
`auth.login` part of backend/controllers (both locales) against the code.

## Plan

1. Re-verify each audit finding in the code; fix or note.
2. Catalogs (audit actions, notification kinds): grouped tables with examples + link to the catalog file.
3. Beginner intros: how sign-in works (auth.md), how the client connects (websocket.md).
4. `pnpm docs:build && pnpm docs:verify`, prettier on changed files.

## Notes

- Every audit lead re-verified in the code; all applied. Corrections beyond the plan, found while verifying:
    - `auth.md` "own sign-in" example: `auth.login` now takes `origin` and returns `SessionDevice | null`; the
      logout example is the real handler (`HttpContext<LogoutInput>`, `authService.logout`).
    - `oauth.md` "add a provider": the old steps did not compile (`fetchJson` is not generic, `oauthConfig[provider]`
      needs the `OAuthConfig` field, `SUPPORTED_PROVIDERS` `satisfies OAuthProvider[]` needs the shared type first,
      and `handleCallback` refuses a provider without PKCE other than facebook). Rewritten in compile order.
      Sanity check: a throwaway Discord provider (shared type, config, service, SocialAuthButtons) passed
      `pnpm --filter backend typecheck` and `pnpm --filter frontend typecheck`; reverted, not committed.
    - `oauth.md` self-hosted GitLab: the addresses are `GITLAB_*_ENDPOINT` constants, not `createGitLabClient()`.
    - `security.md`: added `mfaVerifyUser` row; `changePasswordUser` is spent by the step-up password.
    - `audit-log.md`, `web-push-notification.md`: no test parses their tables (grep of `*.spec.ts`/`*.test.*`), so
      the incomplete tables became group tables with examples + links to the catalogs.
- After merging origin/dev (feat-494): `websocket.md` says `wss` in production-like mode (`isProductionLike`).
- No `@include` regions: a code include needs `.github/workflows/docs.yml` `paths`, a workflow change that
  must be run by hand (AGENTS.md); the samples here are short and corrected by hand.
- Review fixes: recovery-session row of the WS "if not" table (active recovery → `403 recovery_session`, expired
  window → empty token); OAuth "four code files" wording; development history (feature numbers, "раніше / used to")
  removed from the pages in scope, rationale kept in words; the `mfa.md` deployment note about tickets opened
  before an old release and the `roles-capabilities.md` note about a removed route were history only and were
  replaced (the latter by the current fact); sign-in sample imports; security table cells; audit-log intro roles;
  passwordless `recent_sign_in` for linking.
