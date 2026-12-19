# Client and server boundaries

Start with two questions. Can the same person use the same account on each surface? Which records and fields
may that account see? A new platform often changes only the first step of sign-in. A new audience can change
every query.

| Product shape | Example | What to reuse or change |
| --- | --- | --- |
| Same account on several devices | STEMina Play | Use the template as shipped. Web and desktop send a cookie. Mobile uses OAuth with PKCE. All call the same API. |
| Public site alongside an app | STEMina Landing | Keep public pages separate from the signed-in UI. Register any public API routes before membership checks and select only public fields. |
| Different permissions within one org | An editor and an owner | Use the existing roles. Both can write notes. Only the owner can list members by default. |
| Access through a relationship | STEMina Classes teacher, student and parent | Keep the identities separate. Verify the specific teaching or family link on the server before returning a student's records. A parent role alone grants no link. |
| Different views of the same data | Macey Clinic and Patient | Keep staff and patient identities separate. Return only the patient's own details and permitted availability. Never send a full staff response to a patient client. |

The last two models require product-specific code. This starter has one identity per sign-in and one org and
role per member. It has no family links, patient records or cross-product account linking. When using an external
issuer, verify the intended audience and resolve the subject within the correct product. An email match alone
does not authorize access.

## Run the backend locally

From the repository root, with local Postgres running:

```sh
pnpm dev:setup
pnpm --filter server start
```

Setup installs dependencies, checks that local Postgres is running, migrates it and seeds demo logins and the mobile OAuth client.
The API runs without Vite. In another terminal, try the seeded owner:

```sh
curl -fsS http://localhost:3100/api/health
curl -fsS -c - -o /dev/null -H 'Content-Type: application/json' \
  -d '{"email":"owner@test.com","password":"test-password-123"}' \
  http://localhost:3100/api/auth/sign-in/email |
  curl -fsS -b - http://localhost:3100/api/members
```

The example uses the development password. Expect a list of IDs, names and role keys for Demo Org.
Use `viewer@test.com` to see a 403. Owners can also open Team on web and desktop.

## Where a request goes

- `packages/shared/src/index.ts` defines `createApi`. Web and mobile supply their own authenticated request
  functions. Desktop runs the web app. Add a business call once, then use it on whichever screens need it.
- `apps/server/src/app.ts` registers public routes first. For protected routes, the server resolves the caller,
  loads membership and checks permissions. Read the org from that membership even if the client sends an org ID.
- `apps/server/src/listen.ts` starts the listener and serves the built web app when present. API misses return
  JSON before the web fallback runs.

Web and Electron refresh membership and the visible workspace on focus or return to the foreground.
Expo refreshes on an active AppState. Drafts survive refresh for the same user and workspace.
The server checks current permissions on every request. No polling or persistent connection is required.

Application errors return `{ error, code, requestId }` and `x-request-id`. Use the shared
`readResponse` function for JSON calls. A 401 raises `SignedOut`, `membership_required` raises
`NeedsInvitation` and other errors expose status, code and request ID on `ApiError`. OAuth and
better-auth retain their protocol responses. An AI stream can report a failure after HTTP 200.

| Route | Server rule |
| --- | --- |
| `GET /api/health` | Public. Returns 200 if Postgres answers a query, 503 on database failure. |
| `GET /api/me` | Current member's own profile, org and role. |
| `GET /api/members` | Requires `members.manage`. Lists only this org. |
| `POST /api/invitations` | Requires `members.manage`. Issues a single-use Editor or Viewer link for 24 hours. An optional recipient restricts redemption to that verified email. |
| `GET /api/invitations`, `DELETE /api/invitations/:id` | Requires `members.manage`. List or revoke pending invitations for the current product and org. No codes or digests appear in the list. |
| `POST /api/join` | Requires a signed-in account without membership and a valid single-use link. |
| `POST /api/transfer` | The current owner can transfer ownership to a member of the same org and become Editor. |
| `GET /api/activity` | Requires `members.manage`. Shows the last 50 workspace events, including invites, notes, files, transfers, account deletion and AI usage. Each event identifies the actor, target and outcome. Request IDs link failures and denials to API calls. |
| `POST /api/files` | Requires `notes.write`. A multipart `file` up to 5 MiB on Docker or 4 MiB on Vercel becomes an attachment to a new note. |
| `GET /api/files/:id` | Download by note ID within the current org. Deleting the note removes the attachment. |
| `GET /api/notes` | All notes in this org. |
| `POST /api/notes` | Requires `notes.write` and a nonblank string in `text`. The server sets the author and org. |
| `DELETE /api/notes/:id` | Requires `notes.write`. The delete matches both note ID and org ID. |

Web and desktop expose the team, activity and file controls. Expo displays note text and attachment
names. The signed-out landing page is part of the web app. For deployment, see the
[server release guide](operations/release.md).
