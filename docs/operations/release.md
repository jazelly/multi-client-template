# Release from main

## Local CI and promotion

Create `dev` from the initial `main` and make `dev` the default branch as shown in the
[setup steps](../../README.md#use-it). Merge feature PRs into `dev`. Run `pnpm check` during
development and `pnpm ci:local` when you need the whole suite without releasing.
These call `scripts/check-local.sh` and `scripts/check-local.sh --e2e`, respectively.
On a fresh checkout, install Node 24, enable pnpm and run `pnpm install --frozen-lockfile` first.

The local runner is a shell on your machine or an isolated VM. Confirm `docker info` works as
the test user. Use trusted code and a clean checkout. Keep production credentials, home directory mounts and shared databases out of
the test VM. Test E2E starts a disposable Postgres 17 on loopback, applies migrations, seeds demo
accounts and runs the built web server. It exercises real cookie and PKCE sessions, cross-org access,
file and note permissions, invitations and activity. Two loopback issuers and a streaming AI fixture
check callbacks, token isolation, usage and failure handling without contacting external services.
The local suite does not drive a browser or a native client.

When ready to publish, run this on a clean `dev` checkout.

```sh
git push origin dev
pnpm release:main
```

This fetches both branches and runs `pnpm check:migrations` against `origin/main`. The guard rejects
changes to released SQL, schema snapshots and journal entries. Add a migration for each change.
The guard needs Git history and runs before the suite so the suite can also run on a source archive.
The command then runs a frozen install and the full local suite on the pushed `dev` SHA, then pushes that
exact commit to `main` without force. Failed checks stop the push. Check the **Production** run
for the deploy and smoke result. A successful local push alone says nothing about the live site.
If a release PR is required, run `pnpm ci:local` on its final candidate before merging into `main`.
PRs have no hosted checks. Restrict updates to `main` to the release owner. Direct pushes and
GitHub merges can bypass the local command.

## Connect production once

Create the GitHub `production` environment and allow deployments only from `main`. Set its
`WEB_ORIGIN` variable to the public web origin and `API_ORIGIN` to the public API origin for
split hosting. Use exact HTTPS origins without trailing slashes. Set the **repository** variable
`PRODUCTION_TARGET` last. Until then, the job is skipped and no runner starts.

| `PRODUCTION_TARGET` | API | Web | Production environment configuration |
| --- | --- | --- | --- |
| `vercel` | Vercel | Vercel | Vercel settings for both projects |
| `docker` | Docker | Same Docker service | Cloud settings, omit `API_ORIGIN` |
| `hybrid` | Docker | Vercel | Cloud settings and Vercel settings for web |

**Vercel** — Set variables `VERCEL_ORG_ID`, `VERCEL_WEB_PROJECT_ID` and, for the Vercel API,
`VERCEL_SERVER_PROJECT_ID`. Store `VERCEL_TOKEN` as an environment secret. Use the Terraform
project IDs and [configure each project](hosting.md#3-deploy-the-vercel-projects) before enabling
the workflow. Keep automatic Git deployments off to prevent duplicate builds and PR previews.
Actions calls [Vercel CLI](https://vercel.com/docs/cli/deploy) from the repo root with the
[selected project ID](https://vercel.com/docs/cli/global-options). Vercel builds remotely.
Apply pending migrations to the Vercel API's database before promotion from a trusted admin
environment. The local checks never migrate production.

**Your cloud** — Supply a dedicated SSH account with Docker and Compose v2, reachable from
GitHub-hosted runners. Store `CLOUD_HOST` (`user@host`) and `CLOUD_KNOWN_HOSTS` (the independently
verified known_hosts entry) as variables, and `CLOUD_SSH_KEY` as a secret. On that host create
`~/.config/fieldnotes/production.env` from [the Compose example](../../deploy/lima.env.example)
with private permissions. Use a dedicated host for this Compose project and proxy HTTPS to
`127.0.0.1:33110`. Actions streams the committed build inputs over SSH. The host builds, starts
Postgres, migrates and waits for the app. The database volume and runtime secrets stay on the host.
For a private Lima VM without SSH ingress, use the [manual Lima commands](hosting.md#2-run-the-app-and-postgres-on-lima)
from the released `main` checkout and leave the automatic target unset.

## What gets built

Run **Production** manually on `main` for the first deployment. Later `main` pushes trigger it
automatically. Changes limited to root Markdown, docs, workflows, infra or native clients skip
the hosted job. A started job uses GitHub-hosted minutes even when it finds nothing to deploy.

The release compares the live SHA of each service with `main`. The API reports it in
`/api/health` and Vercel web serves `/release.txt`. A missing or unknown revision triggers a build.
A changed API ships before web. Each changed service must report the new SHA. The final read-only
smoke checks the web shell, database health, registered sign-in configuration and a signed-out 401.
Keep test E2E local. If the product adds a production E2E, run it on GitHub only after a service
it exercises has actually deployed. This template ships a read-only smoke and no scheduled monitor.

- Changes under `apps/web` or `apps/server` deploy the corresponding project. Single-host Docker
  bundles both into one image.
- Shared code, workspace manifests, lockfile, patches and root TypeScript settings affect both.
  Docker build and Compose inputs affect the cloud service. `.vercelignore` affects Vercel.
- After a settings or secret change, dispatch **Production** on `main` with **force** checked.
  For a standalone smoke, set the same origins in your shell and run `pnpm prod:smoke`.
- Review Terraform changes [separately](../../infra/README.md#ci-githubworkflowsinfrayml).
  App releases never apply Terraform.

## Run the server image

For Lima, Cloudflare Tunnel and Vercel, see [Choose a deployment](hosting.md).

Build from the repository root. The image serves the built web app and API together. Postgres is external.

```sh
docker build -t fieldnotes .
docker run --rm --env-file .env.release fieldnotes /app/node_modules/.bin/drizzle-kit migrate
docker run --rm --env-file .env.release -p 127.0.0.1:3100:3100 fieldnotes
```

Create the git-ignored `.env.release` locally or use the host's secret store. Supply a reachable
`DATABASE_URL`, a fresh random `BETTER_AUTH_SECRET`, `WEB_ORIGIN`, `BETTER_AUTH_URL`, `CLIENT_ORIGINS`,
`VERTILE_PRODUCTS` and any confidential client secret named by `secretEnv`.
Use exact HTTPS origins without trailing slashes. For a single public host, set both the web and API
origins to that host. Docker's env file takes the raw JSON array **without enclosing single quotes**.
See [Vertile registration](../vertile-auth.md) for the fields. Never run the demo seed against this database.

Run migrations once before routing traffic. Terminate HTTPS at the host proxy and forward requests to
port 3100. Check `GET /api/health` for a 200 and `GET /api/session/config` for the intended public clients.
For a new workspace, run the following privately. Its output grants owner access.

```sh
docker run --rm --env-file .env.release fieldnotes node --import tsx src/create-org.ts example "Example team"
```

## Back up self-hosted Postgres

Run on a trusted machine with access to the correct Docker daemon. For Lima, prefix the backup command
with `DOCKER_HOST="unix://$(limactl list "$LIMA_INSTANCE" --format '{{.Dir}}/sock/docker.sock')"`.
Check the container name with `docker ps` on that daemon. Use a private backup location outside the repo.

```sh
archive="$HOME/fieldnotes-$(date +%Y%m%d-%H%M%S).dump"
pnpm db:backup fieldnotes-db-1 "$archive"
pnpm db:restore-check "$archive"
```

The custom-format archive includes credentials stored in the database, notes and files. Keep it on
encrypted storage and copy it off the host. An existing filename fails. Verification starts a separate
Postgres 17 container with a memory-backed data directory and no network, restores the complete dump,
queries workspace, member and file counts, then removes the container. Compare the counts with the
source. Nothing here schedules backups or overwrites a running database.

## Native releases

Both clients are off by default. Set repository variables `DESKTOP_RELEASE_ENABLED` and/or
`MOBILE_RELEASE_ENABLED` to `true` only after setup. Limit the GitHub `production` environment to
`main`. A push changing either version file starts one Ubuntu version check when enabled. It compares
the two commits and release tags. Only a higher stable `x.y.z` runs the corresponding build. Use a
manual **Native releases** dispatch on current `main` for the first build or a missed release. This
checks both enabled clients and skips versions already tagged. Check the store before repeating a
partially completed submission. Never move a published tag.

**Desktop** — Set a unique app ID and product name in `apps/desktop/electron-builder.cjs` and an HTTPS
`WEB_ORIGIN`. Supply production secrets `MAC_CSC_LINK`, `MAC_CSC_KEY_PASSWORD`, `WIN_CSC_LINK`,
`WIN_CSC_KEY_PASSWORD`, `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` for signing
and notarization. Bump `apps/desktop/package.json` version for binary changes. Ordinary web releases
appear on the next page load. The macOS and Windows runners build the universal Mac and x64 Windows
packages. After both succeed the workflow publishes installers and update metadata together under
`desktop-vX.Y.Z` in GitHub Releases.

The installed app reads the [electron-updater feed](https://www.electron.build/publish/) at startup
and offers a restart after download. Public repos default to the latest GitHub release downloads.
For a private repo, set `DESKTOP_UPDATE_URL` to an HTTPS feed you host and mirror the release files
including `latest.yml` and `latest-mac.yml` there. Never embed a GitHub token. Verify an older signed
installation updates correctly before distributing it.

**Mobile** — Set the app IDs and scheme in `apps/mobile/app.json`, register the callback and link
the app to EAS. Configure the EAS production environment with `EXPO_PUBLIC_API_URL` and
`EXPO_PUBLIC_PRODUCT_ID`. Configure both platforms' signing and submission credentials, set
`submit.production.ios.ascAppId` in `apps/mobile/eas.json` and complete the initial Google Play upload.
Run the first [EAS builds](https://docs.expo.dev/build/building-on-ci/) interactively to verify setup.
Store `EXPO_TOKEN` as a production secret and bump `expo.version` in `apps/mobile/app.json`. EAS
increments the build numbers and [queues submissions](https://docs.expo.dev/build/automate-submissions/)
to TestFlight and the Google Play internal track. The Ubuntu job waits for builds and marks
`mobile-vX.Y.Z` without replacing the latest desktop release. Verify submission status in Expo.
Public store rollout and updates use the stores' normal controls.
