# Manual configuration

## Sign-in providers

Each product uses a dedicated Vertile issuer. A new product needs a Vertile registration
and a provider allowlist. Reuse provider apps already configured on that issuer. The local demo
supports email and password only.

Run `pnpm --silent infra:auth staging` after [configuring the product](../vertile-auth.md#configure-a-deployment-with-terraform).
Use `issuers[id].provider_callbacks` for provider consoles and `issuers[id].clients` for Vertile.
The former always points to the **issuer**. The latter redirects to the **product**.

| Provider | Issuer-side setup when adding a provider or issuer | Issuer-only settings |
| --- | --- | --- |
| Google | Google Auth Platform → Branding, Audience, Data Access and Clients. Choose a Web application, use the issuer as the authorized JavaScript origin and register the exact Google callback. Use `openid email profile` for sign-in. | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| GitHub | Register one OAuth App per issuer environment. Use the GitHub callback for that issuer. | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` |
| Apple | Configure the Services ID, verified domain and HTTPS return URL in Apple Developer. Rotate the signed client secret before it expires. | `APPLE_CLIENT_ID`, `APPLE_CLIENT_SECRET`, optional `APPLE_APP_BUNDLE_IDENTIFIER` |
| Microsoft | Register a Web redirect URI on an Entra application and choose its supported accounts. | `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, optional `MICROSOFT_TENANT_ID` |

The issuer only offers a provider with both credentials and an enabled client policy. Confirm the
registered client and callback by starting authorization from that app. Seeing a button on a general
account page does not verify that a particular OAuth client can sign in.

Keep provider credentials out of this repo, application env and Terraform state. Google's
[standard OAuth clients](https://docs.cloud.google.com/iam/docs/workforce-manage-oauth-app)
are distinct from workforce identity clients and [IAP clients](https://docs.cloud.google.com/iap/docs/programmatic-oauth-clients).
Use Google Auth Platform for consent, client creation and redirect changes. Complete any required
domain verification and publishing review there.

## Google Maps

Maps API keys and enabled APIs are managed by Terraform (`google_apikeys_key`,
`google_project_service`; see the commented example in
`infra/environments/production/main.tf`). Billing account linkage and budget
alerts are set once in the console:

| Step | Where | Done |
| --- | --- | --- |
| Link billing account | Billing → Account management | ☐ |
| Budget alert | Billing → Budgets & alerts | ☐ |
| Per-API quota caps (optional) | APIs & Services → the API → Quotas | ☐ |

Quotas cap request volume; they are not a hard spending limit.
