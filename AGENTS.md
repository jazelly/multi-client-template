# Working in this repository

Web, desktop and mobile clients share one server in a pnpm monorepo. The server can accept multiple registered Vertile products. See [client and server boundaries](docs/clients-and-server.md) before adding a new audience.

| Path | What | Stack |
| --- | --- | --- |
| `apps/server` | API, sign-in, roles, data | Hono, better-auth, drizzle, Postgres |
| `apps/web` | Browser app; also the UI of the desktop app | Vite, React 19, Tailwind v4, `@agentic-react/vite` |
| `apps/desktop` | Window onto the web app on macOS and Windows | Electron |
| `apps/mobile` | Phone app (iOS, Android, Expo web) | Expo, React Native |
| `packages/shared` | API calls, types and access rules | TypeScript source, no build step |
| `iac.json` | Deployment intent (apps, env routing, credential slots) | `@vertile-ai/iac` |
| `infra/` | Cloud resources, one state per environment | Terraform (native `.tf`) |

## Commands

Run from the repository root.

```bash
pnpm dev          # set up what is missing, then server on 3100 and web on 5173
pnpm desktop      # Electron window onto http://localhost:5173 (APP_URL to change)
pnpm mobile       # Expo; press w for web, i for the iOS simulator
pnpm typecheck
pnpm build        # design check, typecheck and build of apps/web
pnpm check        # local syntax, types, web build, design rules and unit tests
pnpm ci:local     # check plus local HTTP E2E against a throwaway Postgres
pnpm lima:status  # inspect the selected Lima deployment (LIMA_INSTANCE)
pnpm iac:validate # check iac.json and its environment routing, offline
pnpm infra:auth staging --example  # preview public sign-in settings without credentials
pnpm infra:validate      # terraform fmt check and validate for every environment (downloads providers)
pnpm infra:plan staging  # plan one environment against its state outside Git; never applies
```

Schema changes: edit `apps/server/src/schema.ts`, run `pnpm db:generate` in `apps/server`, review and commit the new
file in `apps/server/drizzle/`. `pnpm dev` applies pending migrations. Run `pnpm check:migrations`
against a fetched `origin/main`. Released SQL, snapshots and journal entries are immutable.

Test sign-ins come from `apps/server/src/seed.ts`: `owner@test.com`, `editor@test.com` and `viewer@test.com`, with the
password `TEST_ACCOUNT_PASSWORD` in `apps/server/.env`.

## Branches and CI

- Develop on `dev` or merge short-lived branches into it. Keep PRs and non-production pushes free of
  GitHub-hosted jobs. Run checks locally. Use a trusted, isolated machine or VM for test E2E.
- `main` is production. Only on an explicit release request, run `pnpm release:main` on clean, pushed
  `dev`. It checks the exact commit and pushes it to `main`. Never skip failed or missing checks.
- GitHub handles [production](docs/operations/release.md) deployment and read-only smoke. Keep the
  target paths in `scripts/production.mjs` current when a service gains a dependency. Keep automatic
  Vercel Git deployments off. Terraform applies stay manual and protected.

## How sign-in works

For Vertile products, read [the integration guide](docs/vertile-auth.md) before adding credential or
account flows. In Vertile mode the server checks the product and API audience and binds membership by
issuer, product and subject. Keep the local issuer disabled in this mode. Use `pnpm --filter server org:create`
with a product ID and workspace name for a new workspace. The following describes the standalone demo.

- Web and desktop post the email and password to `/api/auth/sign-in/email` and get a session cookie. In development
  the Vite dev server proxies `/api` to the server, so the cookie stays on one origin.
- The phone app opens the server's hosted `/sign-in` page with OAuth authorization code + PKCE (`apps/mobile/src/auth.ts`),
  keeps the tokens in the keychain, and sends `Authorization: Bearer`. The OAuth client and its redirect URIs are
  `MOBILE_CLIENT` in `apps/server/src/auth.ts`, registered by the seed.
- The server's `/api/*` middleware accepts either, then loads the person's org and role.

## Roles and permissions

- The product fixes the permission list (`PERMISSIONS` in `packages/shared/src/access.ts`). Each org owns its roles
  and which permissions each holds (`roles` table); each account can join one org with one role.
- The server decides. Every handler that changes data calls `requirePermission`. Clients call `can()` only to hide
  controls; never rely on hiding.
- A new permission: add it to `PERMISSIONS`, check it in the handler, add it to the `DEFAULT_ROLES` that should have it.

## AI chat

Read [AI chat](docs/ai-chat.md) before adding model calls. The server owns the provider key, model and
system prompt. Require `ai.chat` on the server. Web, Electron and Expo use `@app/shared/chat`.
Keep chat optional and never attach workspace data to a prompt implicitly. Log usage and outcomes,
never chat text, provider errors or secrets.

## Adding a feature

Notes are the example resource that touches every layer. A new resource follows the same path: table in `schema.ts`
(with `orgId`), migration, routes in `apps/server/src/app.ts` before the API 404 handler, types and calls in `packages/shared`,
then screens in `apps/web` and `apps/mobile`. Check permissions on restricted reads as well as writes.
Derive the org and actor from the signed-in member. Delete notes once you have your own.

## Hosting

Read [Choose a deployment](docs/operations/hosting.md) before changing hosting. Vercel loads the default
export of `apps/server/src/app.ts`. The standalone process uses `apps/server/src/listen.ts`. Keep the
web callback on the web origin and the resource audience on the API origin. Keep VM credentials and
connector tokens in the ignored deployment env files. Never expose Postgres through the tunnel.

## Engineering rules

- Build the smallest end-to-end version that satisfies the current goal: one working path from input to a result the
  user can see. A new mechanism needs a current acceptance criterion, an explicit contract, a reproduced failure, or
  an immediate security, privacy, financial or data-loss risk; say which before adding it.
- Do not prebuild queues, retries, offline sync, plugin systems, broad configuration, compatibility layers or
  microservices.
- One version of each shared dependency, set in the `catalog` of `pnpm-workspace.yaml`. Upgrade React and React
  Native together with the Expo SDK (`npx expo install --check` in `apps/mobile`).
- Never commit real secrets: `.env` files are ignored, `.env.example` holds development-only values.
- `iac.json` (manifest version 2) holds deployment intent and non-secret values only. Secrets for staging and
  production go in `.iac/private.json`, which `pnpm iac:scaffold` creates and git ignores.
- Cloud resources are native Terraform in `infra/`; `vertile-iac render/plan/apply` are deprecated and not used. Each
  setting has one owner, listed in `infra/README.md` (Terraform owns Vercel project settings, `vertile-iac env` owns
  Vercel env vars). Settings no provider supports go in `docs/operations/manual-config.md`. Never run
  `terraform apply` locally against staging or production without being asked; CI applies through the protected
  manual workflow.
- Code, comments, identifiers and UI text are in English.

## Product styling

Shared UI standards and components belong in Noop UI. Consume its published `noop-ui` exports and CSS
as dependencies. Keep the following tokens specific to the Fieldnotes example.

`apps/web/src/theme.css` is the single source of colours, type sizes, radii, shadows and fonts; Tailwind's defaults
are switched off. `pnpm build` runs `apps/web/scripts/check-design.mjs`, which fails on hex colours outside
`theme.css` and on arbitrary colours, font sizes, radii, shadows and fonts. A new value is a design decision: add a
token with a comment saying where it is used. Arbitrary values are for layout geometry only
(`grid-cols-[180px_1fr]`). Use Lucide icons, give every icon-only button an accessible name, and never show status by
colour alone.

Check UI changes in a real browser before calling them done.

## Feature flags

Follow [Vertile feature flags](docs/feature-flags.md). Use the server OpenFeature client, a product-specific key and a safe default.
