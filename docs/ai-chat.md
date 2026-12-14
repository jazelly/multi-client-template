# AI chat

Chat is optional. With no key or no model, clients hide the Chat tab and the rest of the app runs normally.
The app uses one server credential per deployment. Everyone granted `ai.chat` can spend against it.
Use a dedicated key and set a provider spending limit before inviting users. Never expose a demo server
with seeded public passwords to the internet.

## Enable chat

Start with `pnpm dev` to create `apps/server/.env`. Add these values there, replacing the placeholder
with a server-side API key and choosing a model your account can use. Restart the server and reload the client.

```dotenv
AI_API_KEY=replace-with-your-provider-key
AI_MODEL=gpt-4.1-mini
AI_BASE_URL=https://api.openai.com/v1
```

The [AI SDK provider](https://ai-sdk.dev/providers/openai-compatible-providers) sends streaming Chat
Completions requests. The base URL defaults to OpenAI. For
[Vercel AI Gateway](https://vercel.com/docs/ai-gateway/sdks-and-apis/openai-chat-completions/chat-completions)
use `https://ai-gateway.vercel.sh/v1`, a Gateway key and a provider-qualified model ID such as
`openai/gpt-4.1-mini`. Use an endpoint you trust. It receives both the bearer key and chat content.
Never put keys in a URL, a `VITE_*` or `EXPO_PUBLIC_*` variable, a client build, or the tracked manifest.

Sign in as an owner or editor, open **Chat**, ask for an outline and send a follow-up. **Stop** cancels
the request. **New chat** clears the conversation. On a physical keyboard Enter sends and Shift+Enter
adds a line. Touch keyboards keep Return for new lines. Web and Electron also support copying a reply.

New workspaces grant `ai.chat` to owners and editors. Viewers cannot call the endpoint. Existing roles
keep their stored permissions when the seed runs again. To enable chat for an existing local demo,
run this once against the demo database only, then reload the app.

```sql
UPDATE roles SET permissions = permissions || '["ai.chat"]'::jsonb
WHERE org_id = 'demo' AND key IN ('owner', 'editor') AND NOT (permissions ? 'ai.chat');
```

## Usage in Activity

Owners can inspect each request in **Activity**. The server records the workspace, actor, model,
request ID, outcome and reported input and output tokens. To estimate USD, supply both
`AI_INPUT_USD_PER_MILLION` and `AI_OUTPUT_USD_PER_MILLION` for the configured model. The estimate
uses the two token counts and rates. Missing counts or rates leave cost unknown. This simple estimate
excludes provider-specific discounts and fees. Failed or cancelled streams can lack usage.
No prompts, replies, provider error bodies or credentials go into the activity table.

## Deploy

- **Manual Lima** uses the same variables in the ignored `deploy/.env.lima`. Run
  `pnpm lima:deploy` from the released `main` commit. The tunnel only forwards requests.
- **Docker and hybrid via Actions** use the [host's production env file](operations/release.md#connect-production-once).
  After changing it, dispatch **Production** on `main` with **force** checked.
- **Vercel API** uses the server entries under `env.metadata.server.variables` in `iac.json`.
  Set the non-secret model and base URL there. Run `pnpm iac:scaffold` and set
  `env.server.AI_API_KEY.staging` and `env.server.AI_API_KEY.production` in the ignored
  `.iac/private.json`. Leave the scaffolded values and model empty to disable chat. With project
  IDs configured, review `pnpm exec vertile-iac env --scope=projects --targets=preview,production`
  before applying changes. Redeploy the API after a key rotation.

## Adapt it

- `apps/server/src/chat.ts` owns the system prompt, provider, model and output limit. The Hono handler
  checks membership and `ai.chat` before calling the provider. It accepts only user and assistant text,
  with a 128 KiB request limit and a 2,048-token output cap. Provider errors are masked.
- `packages/shared/src/chat.ts` exposes `useUnifiedChat` through `@app/shared/chat`. The shared AI SDK
  transport sends up to 20 recent messages within 24,000 UTF-16 code units. Web and Electron use the
  session cookie. Expo resolves its current bearer token on every request.
- `apps/web/src/UnifiedChat.tsx` imports the published `noop-ui` chat components, button and CSS
  ([license](../apps/web/NOOP-LICENSE)). Maintain shared UI standards upstream in Noop UI.
  Expo uses React Native controls with the same hook. No Noop checkout or desktop connection is required.

The app keeps the conversation in client memory. Reloading or signing out clears it. Other devices
do not receive it. The model sees only the system prompt and submitted chat text. Notes, files,
member records and workspace activity are never attached automatically. The provider's own retention
policy applies to the text it receives.
