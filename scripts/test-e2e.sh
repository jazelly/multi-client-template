#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../apps/server"
[[ -f ../web/dist/index.html ]] || { echo 'Run pnpm build first.' >&2; exit 1; }

# Use the same Postgres major as development, with no persistent volume or fixed port.
db=$(docker run --rm -d --tmpfs /var/lib/postgresql/data -p 127.0.0.1::5432 \
  -e POSTGRES_USER=app -e POSTGRES_PASSWORD=app postgres:17-alpine)
trap 'docker rm -f "$db" >/dev/null' EXIT
port=$(docker port "$db" 5432/tcp | cut -d: -f2)
[[ "$port" =~ ^[0-9]+$ ]]
docker exec "$db" timeout 30 sh -ec 'until pg_isready -h 127.0.0.1 -U app -q; do sleep 0.2; done'

# No developer .env, external issuer, AI credentials or production database.
env -i PATH="$PATH" NODE_ENV=test PORT=0 HOST=127.0.0.1 \
  DATABASE_URL="postgres://app:app@127.0.0.1:$port/app" \
  BETTER_AUTH_URL=http://localhost:3100 BETTER_AUTH_SECRET=local-e2e-only-0123456789-abcdef0123456789 \
  TEST_ACCOUNT_PASSWORD=test-password-123 bash -ec '
    drizzle-kit migrate
    node --import tsx src/seed.ts
    node --import tsx ../../scripts/e2e.mjs
    node --import tsx ../../scripts/e2e-services.mjs
  '
