# Single entry point for developer operations.
#
# Every target only delegates to a pnpm script or a script in scripts/; the logic lives
# there, so each target has a pnpm equivalent (see the docs: Make commands). `make` with no target prints the list below. Extra arguments go through ARGS,
# for example: make db-seed ARGS=--demo, make test-e2e ARGS="--project=mock".
# One package: make test PKG=backend.
#
# Kept compatible with GNU Make 3.81 (the macOS default): no .ONESHELL, no grouped targets.
# A target is listed in `make help` when its line ends with `## description`; `##@ Name`
# starts a group. scripts/verify-makefile.mjs checks both and runs as part of `make check`.

.DEFAULT_GOAL := help
# Composite targets (check, init) rely on prerequisites running in order.
.NOTPARALLEL:

PNPM ?= pnpm
PKG ?=
ARGS ?=
NAME ?=
PROFILE ?=
DIR ?=
ENV_FILE := packages/backend/.env

.PHONY: help setup first-run init doctor install env build-shared new-project template-add feature-next-id feature-finish \
	dev dev-backend dev-frontend dev-landing dev-doc-routes prod-local prod-smoke start \
	check check-fast check-static verify-makefile verify-compose verify-modules verify-skills check-bundle-graph check-cold-start check-i18n check-migration-drift typecheck lint lint-fix format format-check \
	test test-e2e test-e2e-landing test-pg test-redis coverage mutants \
	services-up services-down \
	db-create db-migrate db-generate gen-resource gen-screen db-seed db-studio user-role user-mfa-reset mfa-keys queue-keys queue-retry \
	app-build app-up app-down app-seed app-logs \
	docs-dev docs-build docs-preview docs-verify openapi \
	build build-landing preview-landing pwa-images clean

##@ Start

help: ## Show this list
	@awk 'BEGIN { FS = ":.*## " } \
		/^##@ / { printf "\n\033[1m%s\033[0m\n", substr($$0, 5); next } \
		/^[a-z0-9-]+:.*## / { printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2 }' $(MAKEFILE_LIST)
	@echo ''
	@echo 'Options: PKG=<package> for test, ARGS="..." passed to the underlying script.'

setup: doctor install env build-shared ## First run: check tools, install deps, create .env, build shared

first-run: setup services-up db-create db-migrate ## From a clean clone to a running app: setup, services, database, demo accounts
	$(PNPM) --filter backend db:seed --demo
	@echo ''
	@echo 'Ready. Start the app with: make dev (SPA http://localhost:5173, landing http://localhost:5175)'
	@echo 'Demo accounts: SEED_* in packages/backend/.env. Mail, S3, AI and more: .env.optional.example'

init: install build-shared check build ## Session start for agents (init.sh): install, check, build

doctor: ## Check Node, pnpm, Docker and .env
	@sh scripts/doctor.sh

install: ## Install workspace dependencies
	$(PNPM) install $(ARGS)

env: ## Create packages/backend/.env from .env.example with new secrets and demo accounts if missing; add missing queue keys to an existing one
	@node scripts/env-init.mjs

build-shared: ## Build the shared package (builds, bundle graph and Docker read its dist)
	$(PNPM) build:shared

new-project: ## Create a project from this template in its own directory (NAME=<name> PROFILE=base|full, DIR=, ARGS="--repo <owner/name> --git")
	@node scripts/new-project.mjs --name "$(NAME)" --profile "$(PROFILE)" $(if $(DIR),--dir "$(DIR)") $(ARGS)

template-add: ## Add template modules to this project from its template version in .template.json (ARGS="<module…> [--from <template checkout>]")
	$(PNPM) template:add $(ARGS)

feature-next-id: ## Next free feature id from the registry, archive, branches and open PRs (ARGS="--count <n>" or --offline)
	$(PNPM) feature:next-id $(ARGS)

feature-finish: ## Last commit of a feature: row to the archive, feature-state removed (ARGS="<feat-id> --pr <#n> --evidence '<line>'")
	$(PNPM) feature:finish $(ARGS)

##@ Development

dev: ## Backend, frontend and landing dev servers
	$(PNPM) dev

dev-backend: ## Backend dev server only
	$(PNPM) dev:backend

dev-frontend: ## Frontend dev server only
	$(PNPM) dev:frontend

dev-landing: ## Landing dev server only (http://localhost:5175)
	$(PNPM) dev:landing

dev-doc-routes: ## Backend with the /doc/routes route map on (DOC_PAGE=true), for the external API playground
	$(PNPM) dev:doc-routes

prod-local: ## Production-like local run: backend serves the built SPA, plus the landing
	$(PNPM) prod:local $(ARGS)

prod-smoke: ## Production compose on this machine behind Caddy (TLS): landing, ready, sign-up, sign-in
	$(PNPM) prod:smoke

start: ## Start the built backend
	$(PNPM) start

##@ Quality

check: check-static test ## Everything the CI quality job checks: check-static and the unit tests

check-fast: ## Fast inner loop: format, lint, typecheck and tests of what changed since origin/dev (ARGS=--dry-run)
	@node scripts/check-fast.mjs $(ARGS)

check-static: build-shared verify-makefile verify-compose verify-modules verify-skills format-check typecheck lint check-bundle-graph check-cold-start check-i18n check-migration-drift ## make check without the unit tests (CI runs them with coverage)

verify-makefile: ## Check that Makefile targets are described and call existing scripts
	@node scripts/verify-makefile.mjs

verify-compose: ## Check that compose runs the app with the API prefix the image is built for
	@node scripts/verify-compose.mjs

verify-modules: ## Check the module manifests and profiles against the tree (modules/)
	$(PNPM) modules:check

verify-skills: ## Check that the project skills (.claude/skills) name paths, make targets and pnpm scripts that exist
	$(PNPM) skills:check

check-bundle-graph: ## Frontend bundle carries no validation schema (ADR 0005)
	$(PNPM) check:bundle-graph

check-cold-start: ## Frontend /login cold start stays within its gzip budget
	$(PNPM) check:cold-start

check-i18n: ## Locales agree with en and with the keys the frontend reads (unused keys warn)
	$(PNPM) check:i18n

check-migration-drift: ## Drizzle schema matches the migration snapshots (no DB needed)
	$(PNPM) check:migration-drift

typecheck: ## TypeScript checks in every package
	$(PNPM) typecheck

lint: ## ESLint for the whole repository
	$(PNPM) lint

lint-fix: ## ESLint with --fix
	$(PNPM) lint:fix

format: ## Write Prettier formatting
	$(PNPM) format

format-check: ## Check Prettier formatting
	$(PNPM) format:check

##@ Tests

test: ## Unit tests (PKG=backend for one package)
	$(PNPM) $(if $(PKG),--filter $(PKG) )test $(ARGS)

test-e2e: ## Playwright e2e for the frontend
	$(PNPM) --filter frontend test:e2e $(ARGS)

test-e2e-landing: ## Build the landing and run its Playwright smoke tests
	$(PNPM) build:landing
	$(PNPM) --filter landing test:e2e $(ARGS)

test-pg: ## Backend PostgreSQL integration tests (needs services-up)
	$(PNPM) test:pg $(ARGS)

test-redis: ## Backend Redis integration tests (needs services-up)
	$(PNPM) test:redis $(ARGS)

coverage: ## Backend, frontend and shared tests with coverage thresholds, as in CI
	$(PNPM) --filter backend test:coverage
	$(PNPM) --filter frontend test:coverage
	$(PNPM) --filter shared test:coverage

mutants: ## Domain mutants in a git worktree, result in docs/quality/mutants.md; not in make check (ARGS="--only <id>", "--list")
	$(PNPM) mutants $(ARGS)

##@ Services (Docker Compose)

services-up: ## Start PostgreSQL, Redis, S3 and Mailpit (ARGS="redis s3 mailpit" for a subset)
	$(PNPM) services:up $(ARGS)

services-down: ## Stop services and the app, keep the data
	$(PNPM) services:down

##@ Database

db-create: ## Create the database (extensions come from the module migrations)
	$(PNPM) --filter backend db:create

db-migrate: ## Apply Drizzle migrations
	$(PNPM) --filter backend db:migrate

db-generate: ## Generate a migration from the schema
	$(PNPM) --filter backend db:generate $(ARGS)

gen-resource: ## Generate an owner-scoped CRUD feature (ARGS=<name>, or ARGS="--remove <name>")
	$(PNPM) gen:resource $(ARGS)

gen-screen: ## Generate the frontend screen of a generated resource (ARGS=<name>, or ARGS="--remove <name>")
	$(PNPM) gen:screen $(ARGS)

db-seed: ## Seed reference data (ARGS=--demo for demo accounts)
	$(PNPM) --filter backend db:seed $(ARGS)

db-studio: ## Open Drizzle Studio
	$(PNPM) --filter backend db:studio

user-role: ## Give a user a role (ARGS="--email <email> --role <role>")
	$(PNPM) --filter backend user:set-role $(ARGS)

user-mfa-reset: ## Reset a user's second factors (ARGS='--email <email> --reason "<why>"')
	$(PNPM) --filter backend user:mfa-reset $(ARGS)

mfa-keys: ## Generate, rotate or check MFA_ENCRYPTION_KEYS (ARGS="--rotate --write" | ARGS=--check)
	$(PNPM) --filter backend mfa:keys $(ARGS)

queue-keys: ## Generate, rotate or check QUEUE_PAYLOAD_KEYS and QUEUE_DEDUPE_KEY (ARGS=--write | ARGS="--rotate --write" | ARGS=--check)
	$(PNPM) --filter backend queue:keys $(ARGS)

queue-retry: ## Put a dead queue job of a plain type back in the queue (ARGS=<job id>)
	$(PNPM) --filter backend queue:retry $(ARGS)

##@ App in Docker

app-build: ## Build the app and landing images (vibe-template:local, vibe-template-landing:local)
	$(PNPM) app:build $(ARGS)

app-up: ## Services, migrations, the app and the landing, wait until healthy
	$(PNPM) app:up

app-down: ## Stop and remove only the app containers, keep services running
	$(PNPM) app:down

app-seed: ## Seed the app database with demo accounts
	$(PNPM) app:seed

app-logs: ## Follow the app and landing logs
	$(PNPM) app:logs

##@ Documentation

docs-dev: ## VitePress dev server
	$(PNPM) docs:dev

docs-build: ## Build the documentation site
	$(PNPM) docs:build

docs-preview: ## Preview the built documentation site
	$(PNPM) docs:preview

docs-verify: ## Check the built site (links, anchors, key pages)
	$(PNPM) docs:verify

openapi: ## Write the OpenAPI 3.1 document of the HTTP routes to packages/backend/dist/openapi.json
	$(PNPM) --filter backend openapi

##@ Build and clean

build: ## Build every package
	$(PNPM) build

build-landing: ## Build the landing into packages/landing/dist
	$(PNPM) build:landing

preview-landing: ## Serve the built landing (http://localhost:4174)
	$(PNPM) preview:landing

pwa-images: ## Render the frontend PWA icons and splash PNGs from their SVG sources
	$(PNPM) --filter frontend generate:pwa-images

clean: ## Remove build output and node_modules
	$(PNPM) clean
