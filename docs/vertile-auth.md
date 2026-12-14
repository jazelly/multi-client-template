# Vertile Auth

Vertile owns credentials, verification, provider callbacks, sign-in addresses and token issuance.
This server owns workspace membership, invitations and access to notes and files. The default development
demo uses its own better-auth issuer. Configuring Vertile disables the local login and token endpoints.
Production requires Vertile.

## Configure a deployment with Terraform

The template runs without this configuration in local demo mode. For a new deployment,
start with the [example](../infra/modules/vertile-auth/example.tfvars.json). The preview
uses only Terraform and Node. It does not need provider credentials, remote state or an apply.

```sh
pnpm --silent infra:auth staging --example
cp infra/modules/vertile-auth/example.tfvars.json infra/environments/staging/auth.auto.tfvars.json
# Edit the origins, products, clients and policies in the copied file.
pnpm --silent infra:auth staging
```

Repeat for `production` with its own origins. Commit the non-secret input so CI plans the same
configuration. Choose origins from [the hosting table](operations/hosting.md). Use a stable web
hostname even when the app runs on a Vercel preview. Use distinct issuers, client IDs and secrets
for staging and production. Both deployed issuer instances use the `production` URL map in Vertile's
`ClientDef`. Vertile reserves `local` for development.

Each key in `products` needs its own Vertile `issuer` origin, issuer database and signing secret.
Set `audience` to the product's registered resource origin, defaulting to `api_origin`. The web
`callback` defaults to `<web_origin>/api/session/callback/<product-id>`. Only that exact URL or the
explicit shared path `<web_origin>/api/session/callback` is allowed. Set a unique `web_client_id` and optionally
a public `mobile.client_id`. Match `mobile.scheme` to the installed app and set `mobile.web_origin`
only if deploying Expo web. The default policy allows email and Google with open signup. Override
`providers` and `signup` for restricted products. Add `secret_env` with a variable **name** such as
`CLIENT_SECRET_EXAMPLE_WEB` for confidential web and headless email. Omit it for public PKCE.
Keep every actual secret out of Terraform inputs and outputs.

The preview and the environment's `vertile_auth` output share the same fields.

| Field | What to do with it |
| --- | --- |
| `issuers[id].product_clients` and `issuers[id].clients` | Register the ID in Vertile's `PRODUCT_IDS`, its clients in `PRODUCT_CLIENTS` and its ClientDef entries in the issuer registry. Keep other products intact. |
| `issuers[id].add_to_valid_audiences` | Add this resource only to the matching product instance's `VALID_AUDIENCES`. |
| `issuers[id].provider_callbacks` | Check the [provider setup](operations/manual-config.md) on that issuer. Google returns to Vertile, then Vertile returns to the web callback. |
| `server` and `server_secret_names` | For Lima copy the server values into `deploy/.env.lima`, enclosing the JSON array in single quotes. Supply a separate session secret and the same confidential client secret as the issuer. |
| `web` and `mobile` | Use the API origin for Vercel's rewrite and the selected product's public Expo settings for its mobile build. |

Vertile owns its registry. Its operator must sync the **complete** registry for each environment
before the new clients work. Syncing only the example would disable unrelated clients.
A successful Terraform plan cannot establish that the issuer accepted a registration.

For Vercel, sync the public settings and private key names into this repo's `iac.json`:

```sh
pnpm infra:auth staging --sync
pnpm iac:scaffold
pnpm iac:validate
pnpm exec vertile-iac env --scope=projects --targets=preview
```

The first command updates the selected environment's auth metadata. Review the diff, including
any retired client secret names that need manual removal. Fill the corresponding values under
`env.server` in the ignored `.iac/private.json`. The final command is a dry-run. Configure project
IDs first. A hybrid deployment only needs the web project in Vercel. Keep the server values on Lima.

Set `attach_vercel_domains` to true only when Terraform should own the custom hostnames of
the Vercel projects managed by that environment. Import existing bindings first. The tunnel
continues to own its hostname. With shared previews, attach the stable staging alias to the
appropriate deployment separately. Complete DNS verification before trying sign-in.

## Connect a registered product

1. Obtain the issuer origin, product ID and client IDs from the Vertile registry for this environment.
   Register the exact web callback, for example `http://localhost:5173/api/session/callback/example`. The public mobile client
   needs the app's callback, such as `multiclient://auth/callback`, and `http://localhost:8081/auth/callback`
   for Expo web. The product API origin must be allowed as a resource audience. Use product-specific
   schemes for a real app.
2. Set these values in `apps/server/.env` alongside the database URL and a private random
   `BETTER_AUTH_SECRET` of at least 32 characters. These IDs illustrate the shape only.

   ```dotenv
   WEB_ORIGIN=http://localhost:5173
   BETTER_AUTH_URL=http://localhost:3100
   CLIENT_ORIGINS=http://localhost:5173,http://localhost:8081
   VERTILE_PRODUCTS='[{"id":"example","name":"Example","issuer":"http://localhost:4400","webClientId":"example-web","mobileClientId":"example-mobile"}]'
   ```

3. For a confidential web client add `"secretEnv":"EXAMPLE_CLIENT_SECRET"` to its object and supply
   `EXAMPLE_CLIENT_SECRET` **on the server only**. This enables the custom email UI alongside hosted
   login. Register the product verification and reset pages at `<WEB_ORIGIN>/verify-email/<product-id>` and
   `<WEB_ORIGIN>/reset-password/<product-id>` for branded links. The issuer appends the token query.
   The path keeps each link bound to the intended product. Social provider credentials and provider callbacks stay on the issuer.
4. Run `pnpm dev`. In another terminal, run the following **once for a new workspace**.

   ```sh
   pnpm --filter server org:create example "Example team"
   ```

   Open the private link, sign in and accept the owner invitation. Each run creates a separate workspace.
   A link grants its role to the first signed-in identity of the intended product that accepts it within
   24 hours. Share it privately. The database stores a digest of the code. Owners can list and revoke
   pending links under **Team**. Setting a recipient requires a verified matching email in addition to
   the code. Leaving it blank permits anyone with that link and a valid product identity to claim it.
   Team members accept links on the web before using the mobile app.

## Choose the flow

- **Hosted web and desktop** use `GET /api/session/start`. The server signs a short-lived state and PKCE
  verifier cookie. The callback exchanges the code and checks the access token against the selected
  product. The browser receives an HttpOnly, SameSite=Lax cookie scoped to `/api` until token expiry.
  Sign-out removes that cookie. The web app requires sign-in again after expiry. Use email in Electron
  when a social provider disallows embedded browsers.
- **Hosted mobile** reads public settings from `GET /api/session/config`. Set `EXPO_PUBLIC_API_URL` to
  the reachable API origin and `EXPO_PUBLIC_PRODUCT_ID` when several mobile products are registered.
  Expo uses an authorization code and S256 PKCE. Native clients exchange, refresh and revoke directly
  with Vertile. Expo web uses the server's public-client token and revoke endpoints to avoid cross-origin
  restrictions. Tokens live in SecureStore on native devices and local storage in Expo web.
- **Custom web and desktop** use `/api/session/email/:action`. The server calls the issuer's headless
  API for email intent, password or OTP, registration, verification and password reset. Social methods
  returned by email intent start at the issuer's social authorization endpoint. Web client secrets
  and token responses stay out of page JavaScript.
- **Account settings** sends a fresh access token to `/api/v1/account/handoff` and opens the one-use
  hosted link for adding or removing sign-in addresses. Account deletion calls Vertile, removes local
  membership and anonymizes the author. Shared notes, files and activity remain. An owner must first
  transfer ownership in Team. Signing out of this app does not delete the issuer account.

## Identity boundaries

Register one array entry per product. A second entry adds a product selector on the web. All clients for
one entry share the same local identity. The server checks the EdDSA signature, issuer, expiry, API
audience, subject and registered `product_id`. It derives the local ID from the issuer, product and subject.
On invitation acceptance it also checks the userinfo subject and product. Vertile users have no local
credential email. This lets an address change or move without moving a membership.

STEMina Play uses one product across devices. Classes Student, Teacher and Parent are separate products,
as are Macey Patient and Clinic. Separate products in this starter have independent memberships. Business
relationships such as parent access to a student's records require their own authorization rules.

Before launch, check a real hosted callback, a headless sign-in if enabled, and one mobile login against
the registered issuer. Verify that the same product and subject see the same workspace, a different product
cannot redeem its invitation, and an uninvited account cannot read any notes.
