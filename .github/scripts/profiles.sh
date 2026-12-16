#!/bin/bash
# The steps of the profiles workflow (.github/workflows/profiles.yml), one command each, so the
# same run works on a laptop. The projects come from `make new-project PROFILE=base|full`; which
# modules they hold, and which PostgreSQL image they need, is read from each project
# (.template.json, modules/<name>/module.json, POSTGRES_IMAGE of its .env.example): this script
# has no module list of its own.
#
#   profiles.sh new <profile> <dir> <name>    make the project (with --git), its .env for this
#                                             run (PROFILES_PG_PORT, PROFILES_REDIS_PORT,
#                                             PROFILES_APP_PORT, a TOTP secret of the demo admin),
#                                             pnpm install; the template's git status unchanged
#   profiles.sh check <dir>                   make check in the project, check-cold-start aside
#   profiles.sh cold-start <dir>              make check-cold-start in the project
#   profiles.sh e2e <dir>                     mock e2e, then generated screen checks in this disposable project
#                                             (Chromium must be installed: the workflow does it
#                                             with ./.github/actions/playwright-browsers): the specs
#                                             of the base ask which modules are installed, so `base`
#                                             and `full` both pass; a skipped spec is counted, and
#                                             none fails the step
#   profiles.sh screen <dir>                  generated products screen with the live database and Redis
#   profiles.sh services <dir>                PostgreSQL (the project's POSTGRES_IMAGE) and Redis
#                                             by the project's compose file
#   profiles.sh database <dir>                db:create, db:migrate, db:seed --demo
#   profiles.sh app <dir>                     pnpm build, backend start, demo admin sign-in with
#                                             MFA, admin route; the routes of each module answer
#                                             200 when installed, 404 when not, and the `ai`
#                                             prompts list holds every llm_system_prompts row;
#                                             `vector` installed exactly when an installed
#                                             module needs pgvector
#   profiles.sh tests <dir> <no-vector url> <redis url without database>
#                                             make test-redis (database 15) and make test-pg
#                                             (PG_TEST_URL: the project's server,
#                                             PG_NO_VECTOR_TEST_URL, REDIS_TEST_URL database 14);
#                                             executed and skipped counts, a skipped
#                                             test fails the step. The Redis of the tests is a
#                                             stock redis:7-alpine, as in redis-tests.yml; the
#                                             Redis suite retries a failed test up to twice
#   profiles.sh landing <dir>                 pgvector on the landing (src and built) exactly when
#                                             an installed module needs it, in every locale
#   profiles.sh names <dir>                   docs:build, then new-project check-names
#   profiles.sh server <name> <image> <port>  a throwaway PostgreSQL container
#   profiles.sh requires <base dir> <full dir>
#                                             template:add of each module of full missing in base
#                                             whose `requires` base lacks: refused, tree unchanged
#   profiles.sh external <base dir> <full dir> <dir> <no-vector server> <vector server>
#                                             template:add of full minus base on a clone of the
#                                             base project switched to `postgres: external`:
#                                             case 1 (server without pgvector) and case 2 (role
#                                             that may not install it) refused with the tree
#                                             unchanged, case 3 (superuser) written + db:migrate;
#                                             the servers are containers of `server`
#   profiles.sh add <base dir> <full dir>     template:add of full minus base in the base project
#                                             (seeded): existing migrations unchanged, PostgreSQL
#                                             recreated on the new image with the same volume,
#                                             demo admin kept, db:migrate, db:seed twice with the
#                                             same row counts
#   profiles.sh schema <base dir> <full dir>  a fresh database of the full project on the server of
#                                             the base project; the catalog of both databases
#                                             (schema-catalog.sql) must be identical
#   profiles.sh down <dir>                    remove the project's containers and volumes
#
# Ports default to 5432 (PostgreSQL), 6379 (Redis) and 3000 (app).
set -euo pipefail

TEMPLATE="$(cd "$(dirname "$0")/../.." && pwd)"
SCRIPTS="${TEMPLATE}/.github/scripts"

say() { printf '\n== %s\n' "$*"; }
die() {
    echo "profiles: $*" >&2
    exit 1
}

env_file() { echo "$1/packages/backend/.env"; }

# The last value of KEY in the project's .env, without quotes.
env_get() {
    sed -n "s/^$2=//p" "$(env_file "$1")" | tail -n 1 | sed 's/^"\(.*\)"$/\1/'
}

# KEY=VALUE in the project's .env: replaced in place, or added at the end.
env_set() {
    node -e '
        const fs = require("node:fs")
        const [file, key, value] = process.argv.slice(1)
        let text = fs.readFileSync(file, "utf8")
        const line = new RegExp(`^${key}=.*$`, "m")
        text = line.test(text)
            ? text.replace(line, () => `${key}=${value}`)
            : `${text}${text.endsWith("\n") ? "" : "\n"}${key}=${value}\n`
        fs.writeFileSync(file, text)
    ' "$(env_file "$1")" "$2" "$3"
}

# The modules of the project (.template.json), one per line.
modules_of() {
    node -e 'for (const m of require(process.argv[1]).modules) console.log(m)' "$1/.template.json"
}

# Whether an installed module of the project needs pgvector (its manifest's infrastructure).
needs_pgvector() {
    node -e '
        const fs = require("node:fs")
        const root = process.argv[1]
        const { modules } = JSON.parse(fs.readFileSync(`${root}/.template.json`, "utf8"))
        const need = modules.some((name) => {
            const manifest = JSON.parse(fs.readFileSync(`${root}/modules/${name}/module.json`, "utf8"))
            return manifest.infrastructure?.postgres === "pgvector"
        })
        process.exit(need ? 0 : 1)
    ' "$1"
}

# The modules of the full project the base project lacks, in the order of .template.json.
modules_to_add() {
    comm -23 <(modules_of "$2" | sort) <(modules_of "$1" | sort) |
        node -e '
            const add = new Set(require("node:fs").readFileSync(0, "utf8").split("\n").filter(Boolean))
            for (const m of require(process.argv[1]).modules) if (add.has(m)) console.log(m)
        ' "$2/.template.json"
}

compose() {
    (cd "$1" && shift && docker compose --env-file packages/backend/.env "$@")
}

# The PostgreSQL container of the project's compose file.
pg_container() {
    local id
    id="$(compose "$1" ps -q postgres)"
    [ -n "$id" ] || die "no PostgreSQL container of $1"
    echo "$id"
}

# SQL on the project's PostgreSQL (the superuser of its .env): psql -At on the database $2.
psql_project() {
    docker exec -i "$(pg_container "$1")" psql -v ON_ERROR_STOP=1 -At \
        -U "$(env_get "$1" PGSQL_USER)" -d "$2" "${@:3}"
}

# The template's working tree must stay as it was: new-project only reads it.
template_status() { git -C "$TEMPLATE" status --porcelain; }

# The project's working tree is unchanged (its --git commit, nothing else).
assert_clean() {
    local status
    status="$(git -C "$1" status --porcelain)"
    [ -z "$status" ] || die "$2: the tree of $1 changed:
$status"
}

# Run "$@" in the project, expecting it to fail with a message matching $3.
expect_refusal() {
    local dir="$1" what="$2" pattern="$3" output
    shift 3
    if output="$(cd "$dir" && "$@" 2>&1)"; then
        echo "$output"
        die "$what: expected a refusal, the command succeeded"
    fi
    echo "$output" | tail -n 5
    grep -q -- "$pattern" <<<"$output" || die "$what: the refusal does not say \"$pattern\""
    assert_clean "$dir" "$what"
    echo "  ok: refused (\"$pattern\"), tree unchanged"
}

wait_pg() {
    local container="$1" attempt
    for attempt in $(seq 1 60); do
        if docker exec "$container" pg_isready -U postgres >/dev/null 2>&1 &&
            docker exec "$container" psql -U postgres -Atc 'select 1' >/dev/null 2>&1; then
            return
        fi
        sleep 1
    done
    die "PostgreSQL in $container did not start"
}

# Table row counts of the project's database, one "table count" per line.
row_counts() {
    psql_project "$1" "$2" -c "
        SELECT table_name || ' ' || (xpath('/row/c/text()',
            query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name),
                false, true, '')))[1]::text
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        ORDER BY table_name"
}

cmd_new() {
    local profile="$1" dir="$2" name="$3" before
    before="$(template_status)"
    say "new-project NAME=${name} PROFILE=${profile}"
    make -C "$TEMPLATE" --no-print-directory new-project NAME="$name" PROFILE="$profile" \
        DIR="$dir" ARGS=--git
    [ "$(template_status)" = "$before" ] || die "new-project changed the template's tree"
    echo "  template tree unchanged"
    echo "  modules: $(modules_of "$dir" | tr '\n' ' ')"
    echo "  POSTGRES_IMAGE: $(sed -n 's/^POSTGRES_IMAGE=//p' "$dir/packages/backend/.env.example")"

    local pg="${PROFILES_PG_PORT:-5432}" redis="${PROFILES_REDIS_PORT:-6379}"
    local app="${PROFILES_APP_PORT:-3000}"
    env_set "$dir" PGSQL_PORT "$pg"
    env_set "$dir" REDIS_PORT "$redis"
    env_set "$dir" PORT "$app"
    env_set "$dir" APP_URL "http://localhost:${app}"
    env_set "$dir" DOMAIN "127.0.0.1:${app}"
    # new-project wrote the demo accounts; the admin's TOTP secret is set here, so the sign-in
    # can compute its code: 20 random bytes in base32 (the form authenticator apps read).
    env_set "$dir" SEED_ADMIN_TOTP_SECRET "$(node -e '
        const bytes = require("node:crypto").randomBytes(20)
        const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        let bits = 0, value = 0, out = ""
        for (const byte of bytes) {
            value = (value << 8) | byte
            bits += 8
            while (bits >= 5) { out += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5 }
        }
        console.log(out)')"

    say "pnpm install --frozen-lockfile (${name})"
    (cd "$dir" && pnpm install --frozen-lockfile)
}

# make check without check-cold-start: the prerequisites of the project's own check-static (read
# from its Makefile, so the list follows it), then test. The /login budget runs as a step of its
# own (`cold-start`), so the run names it on its own when the project's bundle grows over it.
cmd_check() {
    local targets
    targets="$(sed -n 's/^check-static: *\([^#]*\)##.*/\1/p' "$1/Makefile" | tr ' ' '\n' |
        grep -v -e '^$' -e '^check-cold-start$' | tr '\n' ' ')"
    [ -n "$targets" ] || die "no check-static prerequisites in $1/Makefile"
    say "make check without check-cold-start: ${targets}test ($1)"
    # shellcheck disable=SC2086
    (cd "$1" && make $targets test)
}

cmd_cold_start() {
    say "make check-cold-start ($1)"
    (cd "$1" && make check-cold-start)
}

cmd_e2e() {
    say "frontend e2e (mock) ($1)"
    (cd "$1" && pnpm --filter frontend test:e2e)
    cmd_screen "$1"
}

# Only the disposable profile matrix runs this, after the original project's checks. The
# generated migration stays in that project. Never roll back a migration applied to a live DB.
cmd_screen() (
    cd "$1"
    [ -f .template.json ] && [ ! -f scripts/new-project.mjs ] || die "expected a generated project"
    spec=packages/frontend/e2e-live/profile-products.spec.ts
    [ ! -e "$spec" ] || die "$spec already exists"
    say "generate products and verify the screen ($1)"
    pnpm gen:resource products
    pnpm gen:screen products
    trap 'unlink "$spec"' EXIT
    cat > "$spec" <<'SPEC'
import { USER_1 } from './fixtures'
import { expect, loginInUi, test } from './support'

test('a product survives editing and disappears after deletion', async ({ page }) => {
    await loginInUi(page, USER_1)
    await page.goto('/products')
    const title = 'Profile product ' + String(Date.now())
    const edited = title + ' updated'
    const row = (name: string) =>
        page.getByRole('row').filter({ has: page.getByRole('cell', { name, exact: true }) })
    const save = async (name: string) => {
        await page.getByTestId('products-field-title').fill(name)
        await page.getByTestId('products-save').click()
        await expect(row(name)).toBeVisible()
    }
    await page.getByTestId('products-new').click()
    await save(title)
    await row(title).locator('[data-testid^="products-edit-"]').click()
    await save(edited)
    await page.reload()
    await expect(row(edited)).toBeVisible()
    await row(edited).locator('[data-testid^="products-delete-"]').click()
    await page.getByTestId('confirm-accept').click()
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0)
    await expect(row(edited)).toHaveCount(0)
})
SPEC
    pnpm build:shared
    pnpm --filter frontend typecheck
    pnpm --filter frontend i18n:check
    pnpm --filter frontend exec vitest run ProductsView.spec.ts
    pnpm --filter frontend exec playwright test --project=mock mock/products.spec.ts
    pnpm --filter frontend test:e2e:live:build
    pnpm --filter frontend exec playwright test -c playwright.live.config.ts profile-products.spec.ts
    pnpm gen:screen --remove products
    git diff --exit-code -- packages/frontend/src/router/index.ts packages/frontend/src/locales
    [ ! -e packages/frontend/src/views/ProductsView.vue ] || die "screen was not removed"
)

cmd_services() {
    say "services: postgres, redis ($1)"
    (cd "$1" && make services-up ARGS="postgres redis")
    local container image
    container="$(pg_container "$1")"
    image="$(docker inspect -f '{{.Config.Image}}' "$container")"
    echo "  PostgreSQL image: ${image}"
    [ "$image" = "$(env_get "$1" POSTGRES_IMAGE)" ] || die "the container runs ${image}, not POSTGRES_IMAGE"
}

cmd_database() {
    say "db:create, db:migrate, db:seed --demo ($1)"
    # The seed imports shared/dist.
    (cd "$1" && pnpm --filter shared build && pnpm --filter backend db:create && pnpm --filter backend db:migrate &&
        pnpm --filter backend db:seed --demo)
}

cmd_app() {
    local dir="$1" db port log pid attempt extensions
    db="$(env_get "$dir" PGSQL_DB_NAME)"
    port="$(env_get "$dir" PORT)"
    say "pnpm build ($dir)"
    (cd "$dir" && pnpm build)

    say "backend start, demo admin sign-in ($dir)"
    log="$(mktemp)"
    (cd "$dir/packages/backend" && exec node dist/index.js) >"$log" 2>&1 &
    pid=$!
    for attempt in $(seq 1 60); do
        if curl -fsS "http://127.0.0.1:${port}/$(env_get "$dir" API_PATH_PREFIX)/ready" >/dev/null 2>&1; then
            break
        fi
        if ! kill -0 "$pid" 2>/dev/null; then
            cat "$log"
            die "the backend stopped"
        fi
        sleep 1
    done
    # The prompt rows promptService.load() must have read (0 without the `ai` table).
    local prompts
    prompts="$(psql_project "$dir" "$db" -c "SELECT CASE WHEN to_regclass('public.llm_system_prompts') IS NULL
        THEN 0 ELSE (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM llm_system_prompts',
        false, true, '')))[1]::text::int END")"
    local status=0
    PROFILE_PROMPT_ROWS="$prompts" node "$SCRIPTS/profile-sign-in.mjs" "$dir" "$TEMPLATE" || status=$?
    kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
    if [ "$status" -ne 0 ]; then
        tail -n 60 "$log"
        die "the sign-in failed"
    fi
    # What the modules started with (PromptService of `ai`, jobs), for the log of the run; the
    # module routes and the loaded prompts are asserted by profile-sign-in.mjs above.
    sed 's/\x1b\[[0-9;]*m//g' "$log" | grep -E 'PromptService|job .*registered' | head -n 10 || true
    rm -f "$log"

    extensions="$(psql_project "$dir" "$db" -c 'SELECT extname FROM pg_extension ORDER BY 1' | tr '\n' ' ')"
    echo "  pg_extension: ${extensions}"
    if needs_pgvector "$dir"; then
        grep -qw vector <<<"$extensions" || die "a module needs pgvector, vector is not installed"
    else
        if grep -qw vector <<<"$extensions"; then die "no module needs pgvector, vector is installed"; fi
    fi
    echo "  ok: vector follows the modules"
}

# The summary of a Vitest run ("Test Files  61 passed (61)", "Tests  3 failed | 600 passed |
# 2 skipped (605)"), colours removed. A run without one fails the step.
counts_of() {
    local counts
    counts="$(sed 's/\x1b\[[0-9;]*m//g' "$1" | grep -E '^\s*(Test Files|Tests)\s' | tr -s ' ' || true)"
    [ -n "$counts" ] || die "no Vitest summary in the output"
    echo "$counts"
}

# Run a Vitest suite of the project through make; print its counts; fail when a test skipped.
suite() {
    local dir="$1" out counts
    shift
    out="$(mktemp)"
    (cd "$dir" && "$@") 2>&1 | tee "$out"
    counts="$(counts_of "$out")"
    rm -f "$out"
    echo "$counts"
    if grep -q skipped <<<"$counts"; then die "$*: skipped tests"; fi
}

cmd_tests() {
    local dir="$1" plain="$2" redis="${3%/}" pg
    pg="postgres://$(env_get "$dir" PGSQL_USER):$(env_get "$dir" PGSQL_PASSWORD)@127.0.0.1:$(env_get "$dir" PGSQL_PORT)/postgres"
    # Each suite on a Redis database of its own, the Redis suite first on an empty one, as
    # redis-tests.yml runs it. Its CLIENT PAUSE / KILL and TTL cases are timing-sensitive on a busy
    # runner (the template's own suite failed 1-4 of them in the same job, run 48496546051):
    # each test gets up to two retries, the counts still say what ran.
    say "make test-redis ($dir)"
    suite "$dir" env REDIS_TEST_URL="${redis}/15" make test-redis ARGS=--retry=2
    say "make test-pg ($dir)"
    suite "$dir" env PG_TEST_URL="$pg" PG_NO_VECTOR_TEST_URL="$plain" REDIS_TEST_URL="${redis}/14" make test-pg
}

cmd_landing() {
    local dir="$1" landing="$1/packages/landing" file locale locales built
    say "landing: pgvector follows the modules ($dir)"
    [ -d "$landing/dist" ] || (cd "$dir" && pnpm --filter landing build)
    if needs_pgvector "$dir"; then
        locales=0
        for file in "$landing"/src/content/*.ts; do
            locale="$(basename "$file" .ts)"
            [ "$locale" = types ] && continue
            locales=$((locales + 1))
            grep -q pgvector "$file" || die "content/${locale}.ts does not mention pgvector"
            echo "  content/${locale}.ts: pgvector mentioned"
        done
        # One built index.html per locale (the default locale at the root).
        built="$(grep -rl pgvector --include=index.html "$landing/dist" | wc -l | tr -d ' ')"
        echo "  built pages mentioning pgvector: ${built} (locales: ${locales})"
        [ "$built" -ge "$locales" ] || die "a built locale of the landing does not mention pgvector"
    else
        if grep -rl pgvector "$landing/src" "$landing/dist"; then
            die "no module needs pgvector, the landing mentions it"
        fi
        echo "  no pgvector in packages/landing/src nor dist"
    fi
}

cmd_names() {
    say "docs:build, check-names ($1)"
    (cd "$1" && pnpm docs:build)
    node "$TEMPLATE/scripts/new-project.mjs" check-names --root "$1"
}

cmd_server() {
    local name="$1" image="$2" port="$3"
    say "PostgreSQL ${image} as ${name} on 127.0.0.1:${port}"
    docker rm -f -v "$name" >/dev/null 2>&1 || true
    docker run -d --name "$name" -e POSTGRES_PASSWORD=postgres -p "127.0.0.1:${port}:5432" \
        "$image" >/dev/null
    wait_pg "$name"
}

cmd_requires() {
    local base="$1" full="$2" module missing tried=0
    say "template:add refuses a module whose requires the project lacks"
    for module in $(modules_to_add "$base" "$full"); do
        missing="$(node -e '
            const fs = require("node:fs")
            const [root, name] = process.argv.slice(1)
            const have = new Set(JSON.parse(fs.readFileSync(`${root}/.template.json`, "utf8")).modules)
            const manifest = JSON.parse(fs.readFileSync(`${process.argv[3]}/modules/${name}/module.json`, "utf8"))
            console.log((manifest.requires ?? []).filter((m) => !have.has(m)).join(" "))
        ' "$base" "$module" "$full")"
        [ -n "$missing" ] || continue
        tried=$((tried + 1))
        echo "  template:add ${module} (requires ${missing})"
        expect_refusal "$base" "template:add ${module}" "requires" \
            pnpm template:add "$module" --from "$TEMPLATE"
    done
    [ "$tried" -gt 0 ] || die "no module of full requires one base lacks: nothing to check"
}

# The host port of a `server` container.
port_of() { docker port "$1" 5432/tcp | head -n 1 | sed 's/.*://'; }

cmd_external() {
    local base="$1" full="$2" dir="$3" plain_container="$4" vector_container="$5"
    local plain vector modules
    plain="$(port_of "$plain_container")"
    vector="$(port_of "$vector_container")"
    modules="$(modules_to_add "$base" "$full" | tr '\n' ' ')"
    say "external database: template:add ${modules}on a clone of $base"
    rm -rf "$dir"
    git clone -q "$base" "$dir"
    cp "$(env_file "$base")" "$(env_file "$dir")"
    node -e '
        const fs = require("node:fs"); const file = `${process.argv[1]}/.template.json`
        const record = JSON.parse(fs.readFileSync(file, "utf8")); record.postgres = "external"
        fs.writeFileSync(file, `${JSON.stringify(record, null, 4)}\n`)
    ' "$dir"
    git -C "$dir" -c user.name=profiles -c user.email=profiles@example.com \
        commit -qam 'postgres: external'
    (cd "$dir" && pnpm install --frozen-lockfile --silent)
    local image_before
    image_before="$(sed -n 's/^POSTGRES_IMAGE=//p' "$(env_file "$dir")")"

    say "case 1: the server has no pgvector (127.0.0.1:${plain})"
    env_set "$dir" PGSQL_PORT "$plain"
    env_set "$dir" PGSQL_USER postgres
    env_set "$dir" PGSQL_PASSWORD postgres
    env_set "$dir" PGSQL_DB_NAME external_case1
    (cd "$dir" && pnpm --filter backend db:create >/dev/null)
    # shellcheck disable=SC2086
    expect_refusal "$dir" "case 1" "has no pgvector extension" \
        pnpm template:add $modules --from "$TEMPLATE"

    say "case 2: pgvector available, the role may not install it (127.0.0.1:${vector})"
    docker exec "$vector_container" psql -v ON_ERROR_STOP=1 -U postgres -c \
        "DROP DATABASE IF EXISTS external_case2" -c "DROP ROLE IF EXISTS app" -c \
        "CREATE ROLE app LOGIN PASSWORD 'app' NOSUPERUSER" -c \
        "CREATE DATABASE external_case2 OWNER app" >/dev/null
    env_set "$dir" PGSQL_PORT "$vector"
    env_set "$dir" PGSQL_USER app
    env_set "$dir" PGSQL_PASSWORD app
    env_set "$dir" PGSQL_DB_NAME external_case2
    # shellcheck disable=SC2086
    expect_refusal "$dir" "case 2" "may not install it" \
        pnpm template:add $modules --from "$TEMPLATE"
    [ -z "$(docker exec "$vector_container" psql -U postgres -d external_case2 -Atc \
        "SELECT 1 FROM pg_extension WHERE extname = 'vector'")" ] ||
        die "case 2 left vector installed"

    say "case 3: a superuser on the pgvector server writes, db:migrate passes"
    env_set "$dir" PGSQL_USER postgres
    env_set "$dir" PGSQL_PASSWORD postgres
    env_set "$dir" PGSQL_DB_NAME external_case3
    # shellcheck disable=SC2086
    (cd "$dir" && pnpm --filter backend db:create && pnpm template:add $modules --from "$TEMPLATE")
    [ "$(sed -n 's/^POSTGRES_IMAGE=//p' "$(env_file "$dir")")" = "$image_before" ] ||
        die "case 3 changed POSTGRES_IMAGE of .env (external: not the project's image)"
    (cd "$dir" && pnpm install --no-frozen-lockfile --silent && pnpm --filter backend db:migrate)
    [ "$(docker exec "$vector_container" psql -U postgres -d external_case3 -Atc \
        "SELECT 1 FROM pg_extension WHERE extname = 'vector'")" = 1 ] ||
        die "case 3: vector is not installed after db:migrate"
    echo
    echo "  ok: written, db:migrate passed, vector installed"
}

cmd_add() {
    local base="$1" full="$2" db modules volume_before volume_after container email out
    db="$(env_get "$base" PGSQL_DB_NAME)"
    email="$(env_get "$base" SEED_ADMIN_EMAIL)"
    modules="$(modules_to_add "$base" "$full" | tr '\n' ' ')"
    container="$(pg_container "$base")"
    volume_before="$(docker inspect -f '{{range .Mounts}}{{.Name}}{{end}}' "$container")"

    say "template:add ${modules}(${base})"
    # shellcheck disable=SC2086
    (cd "$base" && pnpm template:add $modules --from "$TEMPLATE")
    out="$(git -C "$base" diff --name-only --diff-filter=MD -- packages/backend/src/drizzle/migrations)"
    [ -z "$out" ] || die "template:add changed existing migrations:
$out"
    echo "  ok: existing migrations unchanged"
    # A module that needs pgvector switches POSTGRES_IMAGE (compose postgres): the running
    # container must then be on the old image, or the recreate below proves nothing.
    if needs_pgvector "$base"; then
        [ "$(docker inspect -f '{{.Config.Image}}' "$container")" != "$(env_get "$base" POSTGRES_IMAGE)" ] ||
            die "template:add of a pgvector module left POSTGRES_IMAGE at the running image"
        echo "  ok: POSTGRES_IMAGE now $(env_get "$base" POSTGRES_IMAGE)"
    fi

    say "pnpm install, PostgreSQL recreated on $(env_get "$base" POSTGRES_IMAGE)"
    (cd "$base" && pnpm install --no-frozen-lockfile)
    docker pull -q "$(env_get "$base" POSTGRES_IMAGE)"
    cmd_services "$base"
    container="$(pg_container "$base")"
    volume_after="$(docker inspect -f '{{range .Mounts}}{{.Name}}{{end}}' "$container")"
    echo "  volume: ${volume_before} -> ${volume_after}"
    [ "$volume_before" = "$volume_after" ] || die "the PostgreSQL volume changed"
    wait_pg "$container"
    [ "$(psql_project "$base" "$db" -c "SELECT count(*) FROM users WHERE email = '${email}'")" = 1 ] ||
        die "the demo admin is gone"
    echo "  ok: demo admin kept"

    say "db:migrate, db:seed twice"
    (cd "$base" && pnpm --filter backend db:migrate && pnpm --filter backend db:seed)
    local first second
    first="$(row_counts "$base" "$db")"
    (cd "$base" && pnpm --filter backend db:seed)
    second="$(row_counts "$base" "$db")"
    [ "$first" = "$second" ] || die "the second db:seed changed row counts:
$(diff <(echo "$first") <(echo "$second") || true)"
    echo "  ok: the second db:seed changed no row count ($(wc -l <<<"$first" | tr -d ' ') tables)"
}

cmd_schema() {
    local base="$1" full="$2" db out
    db="$(env_get "$base" PGSQL_DB_NAME)"
    say "schema: fresh full database vs base + template:add"
    env_set "$full" PGSQL_PORT "$(env_get "$base" PGSQL_PORT)"
    env_set "$full" PGSQL_USER "$(env_get "$base" PGSQL_USER)"
    env_set "$full" PGSQL_PASSWORD "$(env_get "$base" PGSQL_PASSWORD)"
    env_set "$full" PGSQL_DB_NAME full_fresh
    (cd "$full" && pnpm --filter backend db:create && pnpm --filter backend db:migrate)
    echo
    out="$(mktemp -d)"
    psql_project "$base" "$db" <"$SCRIPTS/schema-catalog.sql" >"$out/base-add.txt"
    psql_project "$base" full_fresh <"$SCRIPTS/schema-catalog.sql" >"$out/full.txt"
    echo "  catalog lines: base + add $(wc -l <"$out/base-add.txt" | tr -d ' '), full $(wc -l <"$out/full.txt" | tr -d ' ')"
    if ! diff -u "$out/full.txt" "$out/base-add.txt"; then
        die "the schema of base + template:add differs from a fresh full database"
    fi
    echo "  ok: identical"
    rm -rf "$out"
}

cmd_down() {
    compose "$1" down -v --remove-orphans
}

[ $# -ge 1 ] || die "usage: profiles.sh <command> … (see the header)"
command="$1"
shift
# The project directories among the arguments (their positions per command) as absolute paths:
# they are read from other working directories (make -C, require()).
case "$command" in
new) dirs="2" ;;
server) dirs="" ;;
requires | add | schema) dirs="1 2" ;;
external) dirs="1 2 3" ;;
*) dirs="1" ;;
esac
args=("$@") # at least one: no command takes none
for i in $dirs; do
    [ "${#args[@]}" -ge "$i" ] || continue
    args[i - 1]="$(node -e 'console.log(require("node:path").resolve(process.argv[1]))' "${args[i - 1]}")"
done
set -- "${args[@]}"
case "$command" in
new) cmd_new "$@" ;;
check) cmd_check "$@" ;;
cold-start) cmd_cold_start "$@" ;;
e2e) cmd_e2e "$@" ;;
screen) cmd_screen "$@" ;;
services) cmd_services "$@" ;;
database) cmd_database "$@" ;;
app) cmd_app "$@" ;;
tests) cmd_tests "$@" ;;
landing) cmd_landing "$@" ;;
names) cmd_names "$@" ;;
server) cmd_server "$@" ;;
requires) cmd_requires "$@" ;;
external) cmd_external "$@" ;;
add) cmd_add "$@" ;;
schema) cmd_schema "$@" ;;
down) cmd_down "$@" ;;
*) die "unknown command ${command}" ;;
esac
