#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $# -gt 1 || ( $# -eq 1 && "$1" != --e2e ) ]]; then
  echo 'Usage: scripts/check-local.sh [--e2e]' >&2
  exit 1
fi

node --check apps/desktop/main.cjs
node --check apps/desktop/electron-builder.cjs
node --check scripts/native-release.mjs
# Web already runs tsc in its build.
pnpm --parallel --filter './apps/*' --filter './packages/*' --filter '!web' typecheck
pnpm build
pnpm test
if [[ "${1:-}" == --e2e ]]; then
  pnpm test:e2e
fi
