// Checks that docker-compose.yml runs the app with the API prefix scripts/docker-build.sh builds
// the SPA for, and the landing on the port docker-build.sh builds it for: the shell's API_PATH_PREFIX, else the one in packages/backend/.env,
// else `api`; the healthcheck asks for /<prefix>/ready. Runs `docker compose config` on a copy
// of the file next to a generated .env, so the result does not depend on the local .env.
// Without the docker CLI it says so and passes: the CI quality job has it.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
    envFileNames,
    interpolatedNames,
    prodComposeProblems,
    requiredNames,
    withPlaceholders,
} from './verify-compose-prod.mjs'

const hasCompose = () => {
    try {
        execFileSync('docker', ['compose', 'version'], { stdio: 'ignore' })
        return true
    } catch {
        return false
    }
}

if (!hasCompose()) {
    console.log('verify-compose: skipped, no `docker compose` here')
    process.exit(0)
}

const dir = mkdtempSync(join(tmpdir(), 'verify-compose-'))
const envFile = join(dir, 'packages', 'backend', '.env')
mkdirSync(join(dir, 'packages', 'backend'), { recursive: true })
copyFileSync('docker-compose.yml', join(dir, 'docker-compose.yml'))

// The PostgreSQL image comes from POSTGRES_IMAGE of packages/backend/.env (.env.example), with no
// default: every generated env file carries the example's value, and one case leaves it out.
const postgresImage = /^POSTGRES_IMAGE=(.+)$/m.exec(
    readFileSync('packages/backend/.env.example', 'utf8'),
)?.[1]

/** `docker compose config --format json` of the copy, for a shell prefix and the env file lines. */
const composeConfig = (shellPrefix, fileLines) => {
    writeFileSync(envFile, fileLines.join('\n') + '\n')
    const env = { ...process.env }
    delete env.API_PATH_PREFIX
    delete env.POSTGRES_IMAGE
    if (shellPrefix !== undefined) env.API_PATH_PREFIX = shellPrefix
    return execFileSync(
        'docker',
        [
            'compose',
            '--project-directory',
            dir,
            '-f',
            join(dir, 'docker-compose.yml'),
            '--env-file',
            envFile,
            '--profile',
            'app',
            'config',
            '--format',
            'json',
        ],
        { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    )
}

/** The prefix and healthcheck of the app and migrate services for a shell value and a file. */
const resolve = (shellPrefix, fileLines) => {
    const { services } = JSON.parse(
        composeConfig(shellPrefix, [`POSTGRES_IMAGE=${postgresImage}`, ...fileLines]),
    )
    return {
        postgresImage: services.postgres.image,
        app: services.app.environment.API_PATH_PREFIX,
        migrate: services.migrate.environment.API_PATH_PREFIX,
        health: services.app.healthcheck?.test?.join(' ') ?? '',
        landing: services.landing,
    }
}

/**
 * The landing service (packages/landing): in the `app` profile, published on 127.0.0.1 at
 * LANDING_PORT (the port scripts/docker-build.sh compiles into the landing as its own address),
 * with a healthcheck. Returns the problems.
 */
const landingProblems = (landing, wantPort) => {
    if (landing === undefined) return ['no `landing` service in the app profile']
    const problems = []
    const port = landing.ports?.[0]
    if (port?.host_ip !== '127.0.0.1')
        problems.push(`landing is published on ${port?.host_ip}, not 127.0.0.1`)
    if (String(port?.published) !== wantPort)
        problems.push(`landing is published on ${port?.published}, not LANDING_PORT ${wantPort}`)
    if (port?.target !== 8080)
        problems.push(`landing targets ${port?.target}, nginx listens on 8080`)
    if (!(landing.healthcheck?.test ?? []).join(' ').includes('/healthz'))
        problems.push('landing has no /healthz healthcheck')
    return problems
}

const cases = [
    {
        name: 'the shell wins over the file',
        shell: 'v1',
        file: ['API_PATH_PREFIX=api'],
        want: 'v1',
    },
    {
        name: 'the file when the shell has none',
        shell: undefined,
        file: ['API_PATH_PREFIX=v2'],
        want: 'v2',
    },
    { name: '`api` when neither has one', shell: undefined, file: [], want: 'api' },
]

/** The postgres service runs POSTGRES_IMAGE, and a file without it stops naming the variable. */
const postgresImageProblems = () => {
    if (postgresImage === undefined) return ['packages/backend/.env.example has no POSTGRES_IMAGE']
    const problems = []
    const got = resolve(undefined, []).postgresImage
    if (got !== postgresImage)
        problems.push(`postgres runs ${got}, not POSTGRES_IMAGE ${postgresImage}`)
    try {
        composeConfig(undefined, [])
        problems.push('docker-compose.yml resolves without POSTGRES_IMAGE')
    } catch (error) {
        if (!String(error.stderr).includes('POSTGRES_IMAGE'))
            problems.push(`a file without POSTGRES_IMAGE fails without naming it: ${error.stderr}`)
    }
    return problems
}

let failed = 0
try {
    for (const problem of postgresImageProblems()) {
        failed += 1
        console.error(`verify-compose: ${problem}`)
    }
    for (const [file, want] of [
        [[], '8080'],
        [['LANDING_PORT=9090'], '9090'],
    ]) {
        for (const problem of landingProblems(resolve(undefined, file).landing, want)) {
            failed += 1
            console.error(`verify-compose: ${problem}`)
        }
    }
    for (const c of cases) {
        const got = resolve(c.shell, c.file)
        const ok =
            got.app === c.want && got.migrate === c.want && got.health.includes(`/${c.want}/ready`)
        if (!ok) {
            failed += 1
            console.error(`verify-compose: ${c.name}: want ${c.want}, got ${JSON.stringify(got)}`)
        }
    }
    failed += checkProdCompose()
} finally {
    rmSync(dir, { recursive: true, force: true })
}

if (failed > 0) process.exit(1)
console.log(
    `verify-compose: ${String(cases.length)} prefix cases, POSTGRES_IMAGE, the landing service and docker-compose-prod.yml passed`,
)

/**
 * docker-compose-prod.yml with .env.prod.example: every variable it interpolates is in
 * the example; with the secrets filled in it resolves and follows the plan
 * (verify-compose-prod.mjs); without a required variable it stops with that variable's name.
 */
function checkProdCompose() {
    const report = (problem) => {
        console.error(`verify-compose: docker-compose-prod.yml: ${problem}`)
        return 1
    }
    const text = readFileSync('docker-compose-prod.yml', 'utf8')
    const example = readFileSync('.env.prod.example', 'utf8')
    const listed = envFileNames(example)
    let problems = 0
    for (const name of interpolatedNames(text)) {
        if (!listed.has(name)) problems += report(`${name} is not in .env.prod.example`)
    }
    const required = requiredNames(text)
    const envFile = join(dir, 'prod.env')
    const config = (envText) => {
        writeFileSync(envFile, envText)
        // The shell's values would win over the env file: only the file counts here.
        const own = new Set(interpolatedNames(text))
        const env = Object.fromEntries(
            Object.entries(process.env).filter(([name]) => !own.has(name)),
        )
        return execFileSync(
            'docker',
            [
                'compose',
                '-f',
                'docker-compose-prod.yml',
                '--env-file',
                envFile,
                'config',
                '--format',
                'json',
            ],
            { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
        )
    }
    const filled = withPlaceholders(example, required)
    for (const problem of prodComposeProblems(JSON.parse(config(filled))))
        problems += report(problem)
    // A deploy without a required value stops at once and names it.
    const missing = 'APP_DOMAIN'
    if (!required.includes(missing)) problems += report(`${missing} is not required`)
    try {
        config(filled.replace(/^APP_DOMAIN=.*$/m, 'APP_DOMAIN='))
        problems += report(`resolves with an empty ${missing}`)
    } catch (error) {
        if (!String(error.stderr).includes(missing)) {
            problems += report(
                `an empty ${missing} fails without naming it: ${String(error.stderr)}`,
            )
        }
    }
    return problems
}
