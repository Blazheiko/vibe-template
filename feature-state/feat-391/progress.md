# feat-391: no work outlives its test (password-reset-service.spec.ts)

## State

In progress on `fix/feat-391-teardown-flake`.

## Notes for Next Session

- Cause: the spec does not mock the notification center; `userNotificationService.security`
  starts `notificationService.notify` (fire-and-forget by design), whose delivery runs Drizzle
  queries against the real PostgreSQL on localhost:5432. Drizzle's query log is `console.log`; it
  lands in later tests or after the file ends.

## Evidence of Completion

(pending)
