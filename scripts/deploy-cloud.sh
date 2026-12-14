#!/usr/bin/env bash
set -euo pipefail
: "${CLOUD_HOST:?Set CLOUD_HOST to user@host}" "${CLOUD_KNOWN_HOSTS:?Pin the SSH host key}" "${CLOUD_SSH_KEY:?Set CLOUD_SSH_KEY}"
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]]
keys=$(mktemp -d)
trap 'rm -rf "$keys"' EXIT
umask 077
printf '%s\n' "$CLOUD_SSH_KEY" > "$keys/id"
printf '%s\n' "$CLOUD_KNOWN_HOSTS" > "$keys/known_hosts"

# Send only committed build inputs. The production env file stays on the Docker host.
git archive "$GITHUB_SHA" Dockerfile .dockerignore .npmrc package.json pnpm-lock.yaml pnpm-workspace.yaml \
  tsconfig.base.json apps/web apps/server packages/shared deploy/compose.yaml scripts/deploy-compose.sh |
  ssh -i "$keys/id" -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$keys/known_hosts" \
    -- "$CLOUD_HOST" "export RELEASE_SHA=$GITHUB_SHA;"'
      set -eu
      dir=$(mktemp -d)
      trap "rm -rf -- \"$dir\"" EXIT
      cd "$dir"
      # Keep Git file modes so the unprivileged Node process can read the image.
      tar -xpf -
      ln -s "$HOME/.config/fieldnotes/production.env" deploy/.env.lima
      bash scripts/deploy-compose.sh
    '
