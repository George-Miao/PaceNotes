# Security

PaceNotes protects a trip through unguessable capability URLs, optional OpenID Connect sign-in, strict logging hygiene, and isolated provider and database boundaries.

## Protecting the trip URL

### Link-only and sign-in modes

- **Without configured sign-in**: the random trip ID in `/trips/<id>` grants view, edit, share, and delete access.
- **With OpenID Connect configured**: a signed-in person still needs the trip link to open or edit a trip. See [optional sign-in](deployment.md#optional-sign-in) for configuration and rollout rules.

There is no trip owner, membership list, or trip directory. Treat the complete URL as a secret in both modes. Rotation and revocation of a shared trip URL are not part of the MVP.

### Anonymous itinerary viewing

With sign-in enabled, trips are private by default, including existing trips. A signed-in editor with the link can enable anonymous viewing in the planner.

- **Included in anonymous view**: itinerary notes and the map.
- **Excluded from anonymous view**: tripmates, expenses, payments, balances, and the editable collaboration document.

Turning off anonymous viewing does not recall a copy that someone already saved.

### Exposure and data boundaries

Trip pages send `noindex`, `nofollow`, `noarchive`, and `no-referrer`. PaceNotes has no trip search, index, sitemap entry, or public listing. These controls reduce accidental exposure, but they do not replace authentication.

Do not store private, regulated, or safety-critical data in a trip. Anyone who receives the URL can copy its contents, and hard deletion cannot remove a copy that a browser or editor already saved.

## Protecting external API and MCP access

`PACENOTES_EXTERNAL_ENABLED` is off by default. Use TLS for all external traffic.

### Credential modes and scopes

- **External access on, sign-in off**: JSON-RPC uses the trip ID as the bearer credential.
- **External access on, sign-in on**: every external request needs a valid PaceNotes OAuth token or API key, even for a publicly viewable itinerary.

An OAuth token or API key grants full external access to trips whose URLs the caller knows. It does not grant access to account settings, anonymous viewing controls, or hard deletion. In sign-in mode, those web actions require a signed-in browser session.

### Origins, idempotency, and rate limits

- HTTP JSON-RPC allows any browser `Origin`.
- MCP and the JSON-RPC WebSocket require an exact allowed `Origin` when a browser sends one. An `Origin` check is not authentication: a native client can send no `Origin`.
- Creates use 24-hour idempotency receipts in PostgreSQL, with a live Yjs receipt for trip records.
- Rate limits use a hashed client address and a trip scope. The web process does not log the client address or trip content.

## Protecting trip content and logs

### Input validation and rendering

All network and persistence seams validate structured input. Notes render CommonMark with a limited GFM subset, skip raw HTML, pass the rendered tree through `rehype-sanitize`, and open links with `noreferrer`.

### Logging rules

Server logs must not contain:

- Full trip URLs or trip IDs paired with client data
- Place query text
- Trip notes or reservation details
- Google request parameters
- Database credentials, salts, or keys
- API keys, session cookies, OAuth codes, access or refresh tokens, and OIDC client secrets

Startup and health logs can contain an event name, process mode, port, and status.

At the proxy and client layers, keep MCP trip request paths out of reverse-proxy and access logs, and do not publish raw SDK traces.

## Protecting provider keys and Google content

- **Browser key (`GOOGLE_MAPS_API_KEY`)**: visible to browser users by design. Restrict it by exact origin and required interface. Do not use an unrestricted key, and do not reuse the browser key for server work.
- **Server key (`GOOGLE_MAPS_SERVER_API_KEY`)**: use a separate server-only key restricted to Places API (New), and set Google API quotas for paid place search and Place Details calls.
- **Google content**: store only Google Place IDs. Keep Google names, addresses, coordinates, reviews, and photos in memory and within allowed Google map and Places UI Kit surfaces. Never copy that Google content into Yjs or PostgreSQL.

## Protecting sync and durable storage

The `/sync` WebSocket route checks that a trip is active before accepting collaboration messages. With sign-in configured, the connection also requires a valid browser session. Trip deletion marks the row as deleting, closes live document connections, and removes durable data.

Keep PostgreSQL on a private network. Use TLS and managed credentials outside the local Compose stack. Use separate values for `RATE_LIMIT_SALT` in each environment.

## Reporting security issues

Report a security issue through a private repository security advisory. Do not put an active secret URL, key, or exploit detail in a public issue.
