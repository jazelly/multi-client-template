#!/usr/bin/env bash
# Use a named self-hosted Postgres container for backup. Restore only into a new disposable instance.
set -euo pipefail
umask 077
case "${1:-}" in
  backup)
    : "${2:?Usage: pnpm db:backup <container> <new-file.dump>}" "${3:?Provide a new archive path}"
    tmp=$(mktemp "$3.tmp.XXXXXXXX")
    trap 'rm -f "$tmp"' EXIT
    docker exec "$2" sh -ec 'exec pg_dump -Fc -U "$POSTGRES_USER" -d "${POSTGRES_DB:-$POSTGRES_USER}"' > "$tmp"
    # A hard link on the same filesystem fails if the destination already exists.
    [[ -s "$tmp" && ! -d "$3" ]]
    ln "$tmp" "$3"
    echo "Wrote $3"
    ;;
  verify)
    : "${2:?Usage: pnpm db:restore-check <file.dump>}"
    [[ -s "$2" ]] || { echo 'Missing or empty archive.' >&2; exit 1; }
    db=$(docker run --rm -d --network none --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD=verify postgres:17-alpine)
    trap 'docker rm -f "$db" >/dev/null' EXIT
    docker exec "$db" timeout 40 sh -ec 'until pg_isready -h 127.0.0.1 -U postgres -q; do sleep 0.2; done'
    docker exec -i "$db" pg_restore --exit-on-error --no-owner --no-privileges -U postgres -d postgres < "$2"
    docker exec "$db" psql -X -U postgres -v ON_ERROR_STOP=1 -c 'SELECT (SELECT count(*) FROM orgs) AS workspaces, (SELECT count(*) FROM members) AS members, (SELECT count(*) FROM attachments) AS files;'
    echo 'Restore check passed in disposable Postgres.'
    ;;
  *) echo 'Expected backup or verify.' >&2; exit 1 ;;
esac
