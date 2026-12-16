// The API of the base: the calls of each domain over `callApi` and its contracts
// (docs/adr/0005-route-contracts.md). A call that carries no transport option and no logic is not
// wrapped: a composable calls `callApi(contract, input)` itself. What stays here carries a
// policy (`csrfRecovery`, `sessionAfter`, `renewsSession`) or shapes its input or answer. The API
// of a module is in `modules/<name>/api.ts`.
export { authApi } from './auth'
export { mfaApi } from './mfa'
export { passkeyApi } from './passkey'
export { accountApi } from './account'
export { notificationsApi } from './notifications'
export { mainApi } from './main'
export { avatarApi } from './avatar'
export { adminOnlineUsersApi } from './admin'
