# Security

PaceNotes protects a trip through unguessable capability URLs, optional OpenID Connect sign-in, strict logging hygiene, and isolated provider and database boundaries.

## Protecting the trip URL

### Link-only and sign-in modes

- **Without configured sign-in**: the random trip ID in `/trips/<id>` grants view, edit, share, and delete access.
- **With OpenID Connect configured**: a signed-in person still needs the trip link to open or edit a trip. See [optional sign-in](deployment.md#optional-sign-in) for configuration and rollout rules.

There is no trip owner, membership list, or trip directory. Treat the complete URL as a secret in both modes. Rotation and revocation of a shared trip URL are not part of the MVP.

### Anonymous itinerary viewing

With sign-in enabled, trips are private by default, including existing trips. A signed-in editor with the link can select or clear **Public itinerary** in **Trip settings**. Access changes only when the editor selects **Save settings**.

- **Included in anonymous view**: the itinerary, the map, and all alternative routes and notes. A visitor can switch options and compare routes without changing the trip. Do not put private information in an option name or note.
- **Excluded from anonymous view**: uploaded images, attachments and their names, reservation provider and confirmation fields, tripmates, expenses, payments, balances, and the editable collaboration document.

In link-only mode or with **Public itinerary** on, chat apps can show the trip title, dates, duration, and up to three place labels. If Google route previews are enabled, the image can also show the selected route, including overnight stops. The image link does not grant access to the trip. Turning off anonymous viewing disables the image link. It cannot remove copies that a person or chat app already saved.

### Exposure and data boundaries

Trip pages send `noindex`, `nofollow`, `noarchive`, and `no-referrer`. PaceNotes has no trip search, index, sitemap entry, or public listing. These controls reduce accidental exposure, but they do not replace authentication.

Do not store private, regulated, or safety-critical data in a trip. Anyone who receives the URL can copy its contents, and hard deletion cannot remove a copy that a browser or editor already saved.

## Protecting external API and MCP access

`PACENOTES_EXTERNAL_ENABLED` is off by default. Use TLS for all external traffic.

### Credential modes and scopes

- **External access on, sign-in off**: JSON-RPC uses the trip ID as the bearer credential. MCP uses the trip ID in tool arguments and change resource URIs.
- **External access on, sign-in on**: every external request needs a valid PaceNotes OAuth token or API key, even for a publicly viewable itinerary.

An OAuth token or API key grants full external access to trips whose URLs the caller knows. It does not grant access to account settings, anonymous viewing controls, or hard deletion. In sign-in mode, those web actions require a signed-in browser session.

### Origins, idempotency, and rate limits

- HTTP JSON-RPC allows any browser `Origin`.
- MCP and the JSON-RPC WebSocket require an exact allowed `Origin` when a browser sends one. An `Origin` check is not authentication: a native client can send no `Origin`.
- Create requests use 24-hour receipts. Without sign-in, the `trip.create` key and the original input can recover the trip URL from another network. Treat the key as a secret. Use a cryptographically random UUID v4 or at least 32 random characters. Do not use a name, date, or sequence number.
- Rate limits use a hashed peer address and a trip scope. Browser and external callers at the same address share the hourly trip creation limit. A reverse proxy can cause multiple callers to share one limit. The web process does not log the client address or trip content.

## Protecting trip content and logs

### Input validation and rendering

All network and persistence seams validate structured input. Notes render CommonMark with a limited GFM subset, skip raw HTML, pass the rendered tree through `rehype-sanitize`, and open links with `noreferrer`.

### Entry photos and files

Each upload and download requires the trip link; when sign-in is enabled, it also requires a valid editor session (external API keys and OAuth tokens do not grant file access). Uploads also verify same-origin request headers. All editors can download and delete files. PaceNotes serves attachments as `application/octet-stream` downloads with `nosniff`, `private, no-store`, and a sandboxed CSP, and does not scan them for malware. Treat attachments as untrusted files.

A place photo choice saves only the place ID and its index in the photo list; the browser loads the photo directly from Google. For an uploaded cover, the browser encodes a resized JPEG without camera metadata, and the server verifies it is a bounded JPEG before storing it. File attachments keep their original bytes.

Deleting an attachment or replacing or clearing an uploaded cover immediately removes access to the old file and deletes it. Deleting an entry hides its files immediately and retains them for one day so undo can restore the entry. Deleting the trip immediately revokes access to all files and removes them during cleanup. If storage is unavailable, PaceNotes retries removal on later cleanup runs.

### Logging rules

Server logs must not contain:

- Full trip URLs or trip IDs paired with client data
- Place query text
- Trip notes, reservation details, filenames, upload contents, or private storage paths
- Google request parameters
- Database or object storage credentials, salts, or keys
- API keys, session cookies, OAuth codes, access or refresh tokens, and OIDC client secrets

Startup and health logs can contain an event name, process mode, port, and status.

Keep MCP request bodies, resource URIs, and the `Mcp-Name` header out of logs. They can contain trip IDs. Do not publish raw SDK traces.

## Protecting provider keys and Google content

- **Browser key (`GOOGLE_MAPS_API_KEY`)**: visible to browser users by design. Restrict it by exact origin and required interface. Do not use an unrestricted key, and do not reuse the browser key for server work.
- **Server key (`GOOGLE_MAPS_SERVER_API_KEY`)**: allow Places API (New) for external place search and time zones. Keep [Google map previews](deployment.md#trip-link-previews) off unless your agreement permits you to serve map copies to chat apps. Restrict the key to the server's IP address and set quotas for each service. Do not expose the key or Google request URLs to chat apps.
- **Google content**: store only Google Place IDs (and, for a chosen place photo, its index in the photo list). Keep Google names, addresses, coordinates, reviews, and photos in memory and within allowed Google map and Places UI Kit surfaces. Never copy that Google content into Yjs or PostgreSQL.

## Protecting sync and durable storage

The `/sync` WebSocket route checks that a trip is active before accepting collaboration messages. With sign-in configured, the connection also requires a valid browser session. Trip deletion blocks further writes, closes live document connections, revokes access to uploaded files, and removes the document and all creation receipts for the trip. This includes receipts that contain the trip URL. If the process stops during deletion, startup finishes the deletion before it accepts traffic.

Keep PostgreSQL on a private network. Use TLS and managed credentials outside the local Compose stack. Use separate values for `RATE_LIMIT_SALT` in each environment.

## Reporting security issues

Report a security issue through a private repository security advisory. Do not put an active secret URL, key, or exploit detail in a public issue.
