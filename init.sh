#!/bin/bash
# Session start for agents and humans (AGENTS.md, step 4). Thin wrapper over the Makefile:
# `make init` installs dependencies, builds shared, runs `make check` (the same steps as the
# CI quality job: format, typecheck, lint, tests) and builds every package. Stops at the
# first failure.
set -e

cd "$(dirname "$0")"

echo "=== Harness Initialization: make init ==="
make init

echo "=== Verification Complete ==="
echo ""
echo "Next steps:"
echo "1. Start the services and the app: make services-up, then make dev"
echo "   (first run: make db-create db-migrate db-seed ARGS=--demo)"
echo "2. Make it your project: documentation/guide/your-project.md"
echo "3. Working with features and agents: AGENTS.md (registry: git show origin/dev:feature_list.json)"
echo "4. Re-run verification before claiming done: make check"
echo ""
echo "All developer commands: make help"
