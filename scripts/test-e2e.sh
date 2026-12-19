#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../apps/server"
[[ -f ../web/dist/index.html ]] || { echo 'Run pnpm build first.' >&2; exit 1; }

# Use a throwaway database on the local development Postgres.
pg_isready -q -h 127.0.0.1 -p 5432 || { echo "Postgres is not running on 127.0.0.1:5432; start it with 'brew services start postgresql@17'." >&2; exit 1; }
db=multi_client_template_e2e_$$
createdb -h 127.0.0.1 -p 5432 -U app "$db"
trap 'dropdb -h 127.0.0.1 -p 5432 -U app --force "$db"' EXIT
# timestamp columns hold UTC; match the UTC default of the production Postgres image.
psql -X -q -h 127.0.0.1 -p 5432 -U app -d "$db" -c "ALTER DATABASE \"$db\" SET timezone TO 'UTC'"

# No developer .env, external issuer, AI credentials or production database.
env -i PATH="$PATH" NODE_ENV=test PORT=0 HOST=127.0.0.1 \
  DATABASE_URL="postgres://app:app@127.0.0.1:5432/$db" \
  BETTER_AUTH_URL=http://localhost:3100 BETTER_AUTH_SECRET=local-e2e-only-0123456789-abcdef0123456789 \
  TEST_ACCOUNT_PASSWORD=test-password-123 bash -ec '
    drizzle-kit migrate
    node --import tsx src/seed.ts
    node --import tsx ../../scripts/e2e.mjs
    node --import tsx ../../scripts/e2e-services.mjs
  '
