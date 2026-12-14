#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
base=origin/main
# Run on the Git checkout before sending sources to an isolated test machine.
git rev-parse --verify --quiet "$base^{commit}" >/dev/null || {
  echo 'Fetch origin/main before checking released migrations.' >&2
  exit 1
}
files=('apps/server/drizzle/*.sql' 'apps/server/drizzle/meta/*_snapshot.json')
if ! git diff --quiet --no-renames --diff-filter=MDT "$base" -- "${files[@]}"; then
  echo 'Released migrations are immutable. Add a new SQL migration.' >&2
  git diff --name-status --no-renames --diff-filter=MDT "$base" -- "${files[@]}" >&2
  exit 1
fi
# Drizzle executes migrations in journal order. New entries may only be appended.
node --input-type=module - "$base" <<'NODE'
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const journal = 'apps/server/drizzle/meta/_journal.json';
const released = JSON.parse(execFileSync('git', ['show', process.argv[2] + ':' + journal])).entries;
const current = JSON.parse(readFileSync(journal)).entries;
assert.deepEqual(current.slice(0, released.length), released, 'Released journal entries changed');
NODE
echo 'Released migrations unchanged.'
