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
