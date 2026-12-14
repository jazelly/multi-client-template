#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

[[ "$(git branch --show-current)" == dev && -z "$(git status --porcelain)" ]] || {
  echo 'Release from a clean dev checkout.' >&2
  exit 1
}
git fetch origin dev main
sha=$(git rev-parse HEAD)
[[ "$sha" == "$(git rev-parse origin/dev)" ]] || { echo 'Sync dev with origin/dev first.' >&2; exit 1; }
git merge-base --is-ancestor origin/main "$sha" || { echo 'Integrate main into dev first.' >&2; exit 1; }

pnpm check:migrations
pnpm install --frozen-lockfile
pnpm ci:local
[[ "$sha" == "$(git rev-parse HEAD)" && -z "$(git status --porcelain)" ]] || {
  echo 'Checkout changed during the checks. Release again from a clean dev.' >&2
  exit 1
}
git push origin "$sha:refs/heads/main"
