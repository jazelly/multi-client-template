#!/usr/bin/env bash
# Target only this VM's Docker socket. Never switch the user's Docker context.
set -euo pipefail
cd "$(dirname "$0")/.."
vm=${LIMA_INSTANCE:-multi-client-template}
action=${1:-status}
if [[ "$action" == create ]]; then
  exec limactl start --tty=false --name="$vm" --mount-none template:docker
fi
socket=$(limactl list "$vm" --format '{{.Dir}}/sock/docker.sock')
[[ -S "$socket" ]] || { echo "Start $vm first. For a new VM run pnpm lima:create." >&2; exit 1; }
compose=(docker --host "unix://$socket" compose --env-file deploy/.env.lima -f deploy/compose.yaml)
case "$action" in
  deploy)
    exec bash scripts/deploy-compose.sh --host "unix://$socket"
    ;;
  tunnel)
    "${compose[@]}" -f deploy/compose.tunnel.yaml up -d --no-deps tunnel
    ;;
  owner)
    shift
    "${compose[@]}" exec -T app node --import tsx src/create-org.ts "$@"
    ;;
  status)
    "${compose[@]}" ps
    ;;
  *) echo "Usage: scripts/lima.sh create|deploy|tunnel|owner|status" >&2; exit 1 ;;
esac
