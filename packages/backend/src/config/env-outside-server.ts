import { declareEnv } from '#vendor/utils/env/env-semantics.js'

// The variables of the env templates that the server never reads, with their empty-value
// semantics (vendor/utils/env/env-semantics.ts) as their readers apply them.
export const OUTSIDE_SERVER_ENV_SPEC = declareEnv({
    // packages/landing/build/urls.ts: empty is http://localhost:5175.
    LANDING_URL: 'default',
    // docker-compose.yml: `${NAME:-default}`, so empty is the default.
    POSTGRES_IMAGE: 'default',
    APP_PORT: 'default',
    LANDING_PORT: 'default',
    // `make db-seed ARGS=--demo` (scripts/seed/run-seed.ts): an empty account is not seeded.
    SEED_ADMIN_EMAIL: 'disable',
    SEED_ADMIN_PASSWORD: 'disable',
    SEED_USER_EMAIL: 'disable',
    SEED_USER_PASSWORD: 'disable',
    // Empty: the seed generates the admin's TOTP secret and prints it.
    SEED_ADMIN_TOTP_SECRET: 'default',
})
