# Security

## Capability URLs

Without configured sign-in, the random trip ID in `/trips/<id>` grants view, edit, share, and delete access. With OpenID Connect configured, a signed-in person still needs the trip link. There is no owner, membership list, or trip directory. Treat the complete URL as a secret in both modes.

Trip pages use `noindex`, `nofollow`, `noarchive`, and `no-referrer`. PaceNotes has no trip search, index, sitemap entry, or public listing. These controls reduce accidental exposure. They do not replace authentication.

Do not put private, regulated, or safety-critical data in a trip. Anyone who receives the URL can copy it. Hard deletion cannot remove a copy that a browser or editor already saved.

With sign-in enabled, trips are private by default, including existing trips. An editor can enable anonymous viewing in the planner. That view includes itinerary notes and the map, not tripmates, expenses, payments, balances, or the editable collaboration document. Turning off anonymous viewing does not recall a copy that someone already saved.

## External access

`PACENOTES_EXTERNAL_ENABLED` is off by default. With external access on but sign-in off, JSON-RPC uses the trip ID as the bearer credential. With sign-in on, every external request needs a valid PaceNotes OAuth token or API key, even for a publicly viewable itinerary. Either credential grants full external access to trips whose URLs the caller knows. It does not grant access to account settings, anonymous viewing controls, or hard deletion. These web actions require a signed-in browser session in this mode.

HTTP JSON-RPC allows any browser Origin. MCP and the JSON-RPC WebSocket require an exact allowed Origin when a browser sends one. An Origin check is not authentication: a native client can send no Origin. Keep MCP trip request paths out of reverse-proxy and access logs. Do not publish raw SDK traces. Use TLS for all external traffic.

Creates use 24-hour idempotency receipts in PostgreSQL, with a live Yjs receipt for trip records. Rate limits use a hashed client address and a trip scope. The web process does not log the address or the trip content. Set Google API quotas for paid place search and Place Details calls. Use a server-only Places key that is separate from the browser key.

## Input and content

All network and persistence seams validate structured input. Notes use CommonMark with a limited GFM subset. Raw HTML is skipped. The rendered tree passes through `rehype-sanitize`. Links open with `noreferrer`.

Server logs must not contain:

- Full trip URLs or trip IDs paired with client data
- Place query text
- Trip notes or reservation details
- Google request parameters
- Database credentials, salts, or keys
- API keys, session cookies, OAuth codes, access or refresh tokens, and OIDC client secrets

Startup and health logs can contain an event name, process mode, port, and status.

## Provider keys and content

The Google browser key is visible to browser users by design. Restrict it by exact origin and interface. Do not use an unrestricted key. Do not use the browser key for server work.

Store only Google Place IDs. Keep Google names, addresses, coordinates, reviews, and photos in memory and within allowed Google map and Places UI Kit surfaces. Never copy that Google content into Yjs or PostgreSQL.

## Database and sync

Keep PostgreSQL on a private network. Use TLS and managed credentials outside the local Compose stack. Use separate values for `RATE_LIMIT_SALT` in each environment.

The `/sync` WebSocket route checks that a trip is active before it accepts collaboration messages. Trip deletion marks the row as deleting, closes live document connections, and removes durable data. Rotation and revocation of a shared trip URL are not part of the MVP.

## Reports

Report a security issue through a private repository security advisory. Do not put an active secret URL, key, or exploit detail in a public issue.
