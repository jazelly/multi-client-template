# multi-client-template

A starting point for products with one server and several clients: web, desktop (Electron) and mobile (Expo), in a
pnpm monorepo, with Vertile Auth, org-scoped roles and permissions, deployment intent in `iac.json` and
native Terraform in `infra/`.

Fieldnotes is the working example. Web, Electron and Expo share a workspace. Owners invite members
and review activity. Editors and owners can post notes and files. Viewers have read access.

[Client and server boundaries](docs/clients-and-server.md) explains when to share a login, restrict a query,
or separate product identities. It also covers running the backend on its own.
For Vertile products, see [Hosted and headless sign-in with Vertile Auth](docs/vertile-auth.md).
Run `pnpm infra:auth staging --example` to preview [Terraform sign-in settings](docs/vertile-auth.md#configure-a-deployment-with-terraform)
for web, Expo and the issuer, including Google and GitHub callbacks. The demo uses a local email
issuer so it runs without a Vertile registration.

[AI chat](docs/ai-chat.md) is optional. Set `AI_API_KEY` and `AI_MODEL` in the server environment
to enable streaming Markdown chat for owners and editors on web, desktop and mobile. Set
`AI_BASE_URL` for another OpenAI-compatible provider. The clients never receive the provider key.

## Start

Needs Node 24, pnpm 10 and PostgreSQL 17 running on `127.0.0.1:5432` (`brew services start postgresql@17`).

Local development uses the `multi_client_template` database owned by role `app` (password `app`). If you already
copied the old example, update `DATABASE_URL` in `apps/server/.env` before running setup.

```bash
pnpm dev
```

Then open http://localhost:5173 and sign in as `owner@test.com`, `editor@test.com` or `viewer@test.com`
(password `test-password-123`, from `apps/server/.env.example`).

```bash
pnpm desktop   # desktop window onto the web app
pnpm mobile    # Expo: w for web, i for the iOS simulator
```

To try invitations, create a Viewer link under **Team**, sign out and open it as `guest@test.com`
with the same demo password. The guest starts without a membership. Each link works once for 24 hours.
Enter `guest@test.com` as the recipient to restrict the link to that verified address. Revoke unused
links under **Team**. **Activity** shows outcomes and AI usage for this workspace.

## What is inside

- `apps/server` — Hono, Vertile hosted and headless login, local better-auth demo, Drizzle and Postgres.
- `apps/web` — Vite, React 19, Tailwind v4 and the `@agentic-react/vite` dev toolbox.
  Shared chat components and styles come from the `noop-ui` package.
- `apps/desktop` — Electron window onto the web app.
- `apps/mobile` — Expo app with hosted PKCE sign-in and bearer tokens.
- `packages/shared` — typed API calls, shared chat state and transport, plus types and permission rules used by the server.
- `iac.json` — apps, environments, env routing and credential slots for `@vertile-ai/iac` (manifest version 2;
  `pnpm iac:validate`). It does not define cloud resources.
- `infra/` — native Terraform: one root and one state per environment, Vercel projects to start with, optional Cloudflare Tunnel and DNS, plus a commented Google example (`pnpm infra:validate`, `pnpm infra:plan staging`). [infra/README.md](infra/README.md)
  says which tool owns which setting; [docs/operations/manual-config.md](docs/operations/manual-config.md) lists what
  no provider can manage, such as the Google OAuth consent screen and redirect URIs.
- `.github/workflows/` — change-aware production releases from `main`, opt-in native releases and a protected manual Terraform apply.

[AGENTS.md](AGENTS.md) explains how sign-in and permissions work, how to add a feature, and the rules for working in
the repository.

## Use it

On GitHub choose **Use this template**, or:

```bash
gh repo create my-app --template jazelly/multi-client-template --private --clone
cd my-app
git switch -c dev
git push -u origin dev
gh repo edit --default-branch dev
```

Then rename `multi-client-template`, the app scheme `multiclient` (`apps/mobile/app.json`, `MOBILE_CLIENT` in
`apps/server/src/auth.ts`), set `repository` and the Vercel team in `iac.json`, and run `pnpm iac:scaffold` to create
the git-ignored `.iac/private.json` for deployment secrets. Before the first deploy, rename `name_prefix` in
`infra/environments/*/variables.tf` to match `iac.json` `apps[].name`, then follow [infra/README.md](infra/README.md)
(state directory, `terraform providers lock`, importing projects that already exist).

## Develop on dev, release from main

`dev` is the integration trunk. Work there or merge short-lived branches into it. Reserve `main`
for releases. Keep the GitHub default branch on `dev` so PRs target it by default.

| Event or command | Where it runs | GitHub-hosted minutes |
| --- | --- | --- |
| Feature or `dev` push, opening or updating any PR | No automatic jobs | 0 |
| `pnpm check` | Local syntax, types, design rules, web build and unit tests | 0 |
| `pnpm ci:local` | Local machine or trusted VM, adds HTTP E2E with disposable Postgres | 0 |
| `pnpm release:main` | Locally checks the pushed `dev` commit, then fast-forwards `main` | 0 for the local command |
| Configured `main` release | GitHub coordinates changed deployments and runs read-only smoke. Vercel or your Docker host builds. | Yes, including time waiting for deploys |
| [Native releases](docs/operations/release.md#native-releases) | Off by default. With either switch enabled, GitHub checks changed version files on `main` or manual dispatch. Only new versions package. | 0 when off. Otherwise the version job and any build, wait and publish jobs consume minutes. EAS usage is separate. |
| `pnpm check:migrations`, `pnpm db:backup`, `pnpm db:restore-check` | Local Git checkout or self-hosted Docker | 0 |
| `pnpm infra:validate` and `pnpm infra:plan staging` | Local, on demand | 0 |
| Manual production run or protected Terraform apply | GitHub, from `main` only | Yes when the job runs |

Use [the release guide](docs/operations/release.md) to connect production. A new copy has no target.
No scheduled checks, hosted PR suite or persistent self-hosted runner is installed.

[Choose a deployment](docs/operations/hosting.md) for Lima with Cloudflare Tunnel, Vercel web with a
Lima API, or Vercel web and API. The Lima commands use a dedicated VM with no host directory mounts.

[Run the server image](docs/operations/release.md#run-the-server-image) covers Docker, migrations and the first owner.
The production server requires registered Vertile clients. For self-hosted Postgres, practise a
[disposable restore](docs/operations/release.md#back-up-self-hosted-postgres) before a release.
