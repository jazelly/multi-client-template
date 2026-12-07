# Vertile feature flags

Use OpenFeature on the server. Every product and environment gets a separate GO Feature Flag
flag set and evaluation key. New clones must request their own set. Never copy the template key,
embed credentials in a client, or make the relay a sign-in dependency.

1. Set `OFREP_ENDPOINT=http://127.0.0.1:10310` and `VERTILE_FLAGS_KEY` in the ignored
   `apps/server/.env`. Use `https://flags.vertile.ai` with the matching key for hosted servers.
2. Add a boolean to the product's flag set in Vertile Flags. Use lower-case names such as
   `notes.create`. Choose the code fallback to preserve existing behaviour, or false for a new feature.
3. Call `await flag('notes.create', true)` after permission checks and before writing. Return a
   boolean or an unavailable capability through the existing authenticated API if clients need to
   hide controls. Never use a flag to grant access. The server must enforce the switch too.
4. Switch the development default at http://127.0.0.1:10311. After the five-second cache expires,
   submitting a new note while disabled returns 503. Existing notes remain readable.
   The cache is per process and holds the last successful value during outages. Cold starts use the
   specified fallback if the service is unreachable. Only product-wide rules use this cache.

The shared implementation is in `apps/server/src/flags.ts`. Keep feature keys and fallback decisions
in their product handlers. No personal data or note contents are sent to the relay.
