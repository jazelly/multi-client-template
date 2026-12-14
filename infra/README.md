# Infrastructure

See [Choose a deployment](../docs/operations/hosting.md) for the three hosting configurations.

Native Terraform owns every cloud resource in this repository. `iac.json` and
`@vertile-ai/iac` own the application side: apps, environments, env routing,
credential slots and the private value store. [Configure Vertile Auth](../docs/vertile-auth.md#configure-a-deployment-with-terraform)
with `pnpm infra:auth staging --example` before registering products.

```text
infra/
├── backend.hcl.example          # local backend paths (copy outside Git)
├── modules/                     # modules owned by this repo
│   ├── cloudflare-tunnel/
│   ├── vertile-auth/
│   └── vercel-projects/
└── environments/
    ├── staging/                 # one root = one state
    └── production/
        ├── versions.tf          # Terraform + provider versions, backend
        ├── main.tf              # providers and module calls
        ├── auth.tf              # optional auth settings and Vercel callback domains
        ├── variables.tf
        ├── outputs.tf
        └── terraform.tfvars.example
```

## Who owns what

Each setting has exactly one owner. Do not manage it from the other side.

| Setting | Owner |
| --- | --- |
| Vercel projects, framework, root directory, build/output command, Node version | Terraform (`modules/vercel-projects`) |
| Product clients, policies, callback and audience definitions | Terraform (`modules/vertile-auth`). The issuer operator registers and syncs them. |
| Vercel domains | Terraform (`vercel_project_domain.auth`, opt in with `attach_vercel_domains`) |
| Vercel environment variables and secrets | `vertile-iac env` from `iac.json` `env` + `.iac/private.json` (keeps secrets out of state) |
| GitHub Actions environment secrets/variables | `vertile-iac github-actions` |
| Local `.env` files | `vertile-iac sync-env` |
| Cloudflare Tunnel, ingress rules and proxied CNAME | Terraform (`modules/cloudflare-tunnel`) |
| Connector runtime and token | Lima Compose and ignored `deploy/.env.tunnel` |
| Google Maps API key, enabled Google APIs | Terraform (`google_apikeys_key`, `google_project_service`, commented example) |
| Google OAuth consent screen, OAuth clients, redirect URIs | Manual, see [docs/operations/manual-config.md](../docs/operations/manual-config.md) |

Because Terraform owns Vercel project settings, do **not** run
`vertile-iac projects` or `vertile-iac domains` for these projects, and do not
add `providers.vercel.projectDefaults` or per-app `providers.vercel` settings to
`iac.json`. `vertile-iac render/plan/apply` are deprecated and are not used.

## Credentials

Terraform reads provider tokens from the environment only. For Vercel deployments, declare the Vercel token in `iac.json` (the template leaves it out so
`pnpm iac:validate` passes on a fresh clone; validation fails for any declared
slot without a private value):

```json
"credentials": {
  "vercel-api-token": {
    "environments": ["staging", "production"],
    "description": "Vercel API token for Terraform (VERCEL_API_TOKEN) and vertile-iac env."
  }
}
```

Run `pnpm iac:scaffold`, put the value in `.iac/private.json`, and store the
same value as the `VERCEL_API_TOKEN` secret of the `staging` and `production`
GitHub environments for CI.

For a Lima tunnel, use `CLOUDFLARE_API_TOKEN` for the provider. Supply the non-secret `tunnel`
object in the environment tfvars. The connector token goes only to cloudflared.

## State

One root per environment, one state per root, outside Git:

```text
~/.iac/repositories/github/<owner>/<repo>/terraform/app/<env>/
├── backend.hcl
├── terraform.tfstate
└── workspaces/
```

`pnpm exec vertile-iac context --repo-root . --stack=app --environment=<env>`
prints this directory. Copy `backend.hcl.example` there as `backend.hcl` with
absolute paths, then:

```bash
export VERCEL_API_TOKEN=...   # value of the vercel-api-token credential slot
terraform -chdir=infra/environments/staging init -backend-config="$STATE_DIR/backend.hcl"
terraform -chdir=infra/environments/staging plan
```

Only one writer per state. Locally that is you; in CI it is the manual
`apply` job in `.github/workflows/infra.yml`. The local backend cannot be
shared between your Mac and a hosted runner, so before CI applies anything,
move to an S3-compatible backend (see `backend.hcl.example`).

## Provider lock files

Commit `environments/<env>/.terraform.lock.hcl`. Generate or refresh it with:

```bash
terraform -chdir=infra/environments/<env> providers lock \
  -platform=darwin_arm64 -platform=linux_amd64
```

## Staging

Staging creates no separate Vercel projects by default (`manage_vercel_projects = false`).
Previews are manual. Set it to `true` to
create separate `-staging` projects owned by the staging state.

## Adopting resources that already exist

Import before the first apply instead of letting Terraform create duplicates:

```bash
terraform -chdir=infra/environments/production import \
  'module.vercel_projects[0].vercel_project.web' <project_id>
```

Then confirm `plan` shows no replacement.

## Adding a provider

1. Uncomment the provider in `versions.tf` of each environment that needs it.
2. Add the provider block and resources in `main.tf`, or a module in `modules/`.
3. Declare the token as a credential slot in `iac.json` (`credentials`), run
   `pnpm iac:scaffold`, fill it in `.iac/private.json`, and pass it to Terraform
   through the provider's environment variable.
4. Refresh the lock file.

## CI (`.github/workflows/infra.yml`)

Run `pnpm infra:validate` locally when infra changes. Review `pnpm infra:plan staging` or
`pnpm infra:plan production` against the intended state. PRs and pushes start no infra jobs.
Once the shared backend is ready, set repository variable `INFRA_REMOTE_BACKEND=true`.
The only hosted operation is a manual `apply` from `main`. Protect both `staging` and
`production` environments with required reviewers. This job consumes GitHub-hosted minutes.

Each GitHub environment needs `TF_BACKEND_CONFIG` (contents of an S3-compatible `backend.hcl`).
Use variable `MANAGE_VERCEL_PROJECTS`
(`true` or `false`), variable `VERCEL_TEAM` and secret `VERCEL_API_TOKEN` for Vercel. For a tunnel,
set the `CLOUDFLARE_TUNNEL` variable to JSON with `account_id`, `zone_id` and `hostname`, and provide
the `CLOUDFLARE_API_TOKEN` secret. `apply` checks formatting, re-plans and applies that exact
saved plan. Runs for the same environment are serialised.

`apply` uses `-lockfile=readonly`, so it fails until the lock files are
committed. Run `terraform providers lock` (above) once after cloning.
