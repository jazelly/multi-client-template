#!/usr/bin/env bash
# Both the dedicated Lima socket and a cloud Docker host use this release sequence.
set -euo pipefail
compose=(docker "$@" compose --env-file deploy/.env.lima -f deploy/compose.yaml)
"${compose[@]}" build app
"${compose[@]}" up -d --wait db
"${compose[@]}" run --rm --no-deps app /app/node_modules/.bin/drizzle-kit migrate
"${compose[@]}" up -d --wait app
"${compose[@]}" exec -T app node -e "fetch('http://127.0.0.1:3100/api/health').then(async r=>{console.log(await r.json());if(!r.ok)process.exit(1)})"
