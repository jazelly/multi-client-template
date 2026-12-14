#!/usr/bin/env bash
# Native Terraform helpers for infra/. Never applies anything.
#   pnpm infra:validate          fmt check, then init -backend=false and validate every environment
#   pnpm infra:plan [env]        init against the state dir from `vertile-iac context`, then plan (default: staging)
# Provider tokens (VERCEL_API_TOKEN, ...) must already be in the environment; see infra/README.md.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
INFRA=$ROOT/infra
STACK=app

die() { printf '\nError: %s\n' "$*" >&2; exit 1; }
command -v terraform >/dev/null || die "Terraform is not installed (needs >= 1.9, < 2.0)."

case "${1:-}" in
  validate)
    terraform fmt -check -recursive "$INFRA"
    for dir in "$INFRA"/environments/*/; do
      env=$(basename "$dir")
      printf '\n== %s\n' "$env"
      terraform -chdir="$dir" init -backend=false -input=false >/dev/null
      terraform -chdir="$dir" validate
    done
    ;;
  plan)
    env=${2:-staging}
    dir=$INFRA/environments/$env
    [ -d "$dir" ] || die "Unknown environment: $env"
    state_dir=$(cd "$ROOT" && pnpm exec vertile-iac context --repo-root . --stack="$STACK" --environment="$env" \
      | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).terraformStateDirectory))')
    backend=$state_dir/backend.hcl
    [ -f "$backend" ] || die "Missing $backend. Copy infra/backend.hcl.example there with absolute paths."
    terraform -chdir="$dir" init -input=false -backend-config="$backend"
    terraform -chdir="$dir" plan -input=false
    ;;
  *)
    die "Usage: scripts/infra.sh validate | plan [staging|production]"
    ;;
esac
