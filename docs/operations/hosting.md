# Choose a deployment

The same Hono app can run in a Docker container or a Vercel Function. Pick the topology before creating
resources. Each environment uses its own Terraform state.

| Deployment | Web origin | API origin | `manage_vercel_projects` | `tunnel` |
| --- | --- | --- | --- | --- |
| Lima with Cloudflare | `https://app.example.com` | Same as web | `false` | Hostname `app.example.com` |
| Vercel web with Lima API | `https://app.example.com` | `https://api.example.com` | `true` | Hostname `api.example.com` |
| Vercel web and API | `https://app.example.com` | `https://api.example.com` | `true` | `null` |

Production infrastructure defaults to two Vercel projects. Staging defaults to no separate resources.
Follow [Release from main](release.md) for the hosted workflow and the Docker host option.
Use stable HTTPS origins for registered sign-in callbacks. Switching topology in an
existing state can plan deletion of the old project or tunnel. Review the plan and move traffic and
data separately. Terraform does not copy a database.

## 1. Prepare the environment

Follow [Terraform setup](../../infra/README.md) to set the provider tokens, state and environment inputs.
The template uses the protected manual workflow for apply. A tunnel needs the Cloudflare account ID,
zone ID and a new hostname in that zone. Use an API token scoped to managing tunnels and DNS there.
Keep the connector token separate from the Terraform API token.

Register the product following [Vertile Auth](../vertile-auth.md). Set `WEB_ORIGIN` to the browser origin
and `BETTER_AUTH_URL` to the API origin from the table. Register each product's exact callback,
normally `<WEB_ORIGIN>/api/session/callback/<product-id>`. Include the web origin and any Expo web origins in `CLIENT_ORIGINS`.
Mobile uses the API origin as `EXPO_PUBLIC_API_URL`. No production mode enables the demo issuer.

For [optional AI chat](../ai-chat.md#deploy), configure the key and model on the API host only.
Keep all AI settings off the web project, including in hybrid mode.

## 2. Run the app and Postgres on Lima

Skip this section for an all-Vercel deployment. Install Lima 2, the Docker CLI and Compose v2 or later
on the Mac. Docker Desktop does not need to run. Use a dedicated VM name per project and environment.
For manual production releases, run these commands from the root of a clean checkout of the
released `main` commit. For a cloud Docker host with SSH, use the [production workflow](release.md#connect-production-once).

```sh
export LIMA_INSTANCE=my-app-production
cp deploy/lima.env.example deploy/.env.lima
chmod 600 deploy/.env.lima
# Edit the file before deploying. Generate each secret separately with openssl rand -hex 32.
pnpm lima:create
pnpm lima:deploy
pnpm lima:status
curl -fsS http://127.0.0.1:33110/api/health
```

Create the VM only once. The [Lima Docker template](https://lima-vm.io/docs/examples/containers/docker/)
provides a guest Docker daemon. The script disables host mounts and targets that VM's socket explicitly.
Use `limactl start "$LIMA_INSTANCE"` after a shutdown. Run `pnpm lima:deploy` again for a release. It builds
the current checkout, starts the database, runs migrations and waits for the app to become healthy.

Postgres stores data and attachments on the VM's named volume. Its port is private to Compose.
Changing the password in the file does not rotate an existing database password. Back up the database
outside the VM before upgrading or removing it. Deleting the VM removes its volume. The app and tunnel
are offline while the Mac sleeps or the VM is stopped.

### Publish through Cloudflare

The Terraform module creates a remotely managed tunnel, its ingress rules and a proxied DNS record.
It forwards to `http://app:3100` inside Compose. In hybrid mode only paths matching `^/api/.*` reach the
container. All unmatched requests receive 404.

Find the tunnel by the `tunnel_id` output in Cloudflare, then copy its connector token into the git-ignored
`deploy/.env.tunnel` as a single line `TUNNEL_TOKEN=...`. Keep it out of shell history and Terraform state.

```sh
chmod 600 deploy/.env.tunnel
pnpm lima:tunnel
pnpm lima:status
curl -fsS https://api.example.com/api/health
```

Use the actual tunnel hostname. A running connector alone does not prove public routing. Check that the
response is JSON with `ok: true`. For hybrid hosting, also check that the tunnel hostname returns 404 at
`/`. Rerun `pnpm lima:tunnel` after rotating the token. Cloudflare documents
[connector credentials](https://developers.cloudflare.com/tunnel/reference/run-parameters/) and
[Terraform ingress rules](https://developers.cloudflare.com/api/terraform/resources/zero_trust/subresources/tunnels/subresources/cloudflared/subresources/configurations/).

## 3. Deploy the Vercel projects

Skip this section for Docker-only hosting. Use the Terraform project IDs and configure environment
values through `vertile-iac env`. Leave automatic Git deployments disconnected. The production workflow
deploys from the monorepo root. Keep workspace sources outside each app root available to the build.
Never send the server's secrets to the web project.

| Project | Settings |
| --- | --- |
| Web | Vite, root `apps/web`. Supply `API_ORIGIN` as the exact HTTPS origin of the Hono service or API tunnel. |
| Server, all-Vercel only | Hono, root `apps/server`. Supply `DATABASE_URL`, `BETTER_AUTH_SECRET`, `WEB_ORIGIN`, `BETTER_AUTH_URL`, `CLIENT_ORIGINS`, `VERTILE_PRODUCTS` and any client secret referenced by `secretEnv`. |

Use an external Postgres database reachable by the function, with the provider's pooled connection URL
for runtime where available. Before the server release, run `pnpm --filter server db:migrate` with
`DATABASE_URL` explicitly set to the target migration URL. The default local file points at the demo database.

Deploy the API first. Vercel discovers the [Hono default export](https://vercel.com/kb/guide/ship-a-hono-app-on-vercel)
in `src/app.ts`. Only Docker and local development start `src/listen.ts`. Keep the API reachable from
the web project and mobile clients. A Vercel authentication interstitial will block those calls.

Deploy web after setting `API_ORIGIN`. [Programmatic rewrites](https://vercel.com/docs/project-configuration/vercel-ts)
in `apps/web/vercel.mjs` send `/api/*` to that origin and serve the SPA for verification and reset links.
Redeploy web when the origin changes. A Vercel API caps uploads at 4 MiB to leave room under the
[default function payload limit](https://vercel.com/docs/functions/limitations). Docker keeps 5 MiB.

## 4. Verify and invite the first owner

Check `/api/health` and `/api/session/config` on the public web origin. The latter must show the correct
issuer, product IDs and API audience. Confirm an unauthenticated `/api/me` returns 401.

For a **new** workspace only, run `pnpm lima:owner example "Example team"` on the Lima host or
`pnpm --filter server org:create example "Example team"` with the intended Vercel server environment
loaded locally. Keep the single-use invitation private. Complete sign-in on the web origin, accept the
invitation and verify a note from a second client.
