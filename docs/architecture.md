# Architecture

System overview for PaceNotes. For security boundaries and credential rules, see [security.md](security.md); for environment setup, see [deployment.md](deployment.md); for wire contracts, see [external-api.md](external-api.md); for transit routing details, see [routes.md](routes.md).

## Runtime and process topology

PaceNotes runs as a single Nitro and TanStack Start web process (`app/src/launch.mjs`). Before accepting traffic, startup runs ordered Drizzle migrations (`app/src/db/migrate.ts`). The same process and port then serve:

- TanStack Start page routes and request-response server functions (`app/src/routes/`).
- The Hocuspocus collaborative WebSocket endpoint on `/sync` (`app/server/routes/sync.ts`, `app/src/sync/`).
- Private entry media routes on `/media/*` (`app/server/routes/media/`, `app/src/features/media/`) and link preview images on `/og/*` (`app/server/routes/og/`).
- Optional OIDC and OAuth/account routes on `/auth/*`, `/oauth/*`, and `/.well-known/*` when sign-in is configured.
- Optional JSON-RPC v1, SSE, WebSocket, and MCP endpoints on `/api/v1/*` and `/mcp` when `PACENOTES_EXTERNAL_ENABLED=true`.

## Persistent storage (PostgreSQL 18)

PostgreSQL 18 is the durable store (`app/src/db/`):

- **Core trip tables (`schema.ts`):** `trips` (trip metadata, `state`, `public_itinerary`, `preview_id`), `documents` (durable binary Yjs state with cascading delete from `trips`), `trip_images` (cached link preview images), `creation_events` (hashed client creation rate-limit records), and `data_migrations`.
- **Recent trips (`schema.ts`):** `recent_trips` records the last opening time for a signed-in account and trip. The home page combines these links with browser history without adding browser-only links to the account. Forgetting removes the link, not the trip. Deleting an account or trip removes its history rows.
- **Entry files (`schema.ts`, `app/src/features/media/`):** Yjs holds each entry's photo choice and attachment links, while `entry_files` binds each uploaded object to its trip and entry and tracks pending removals. File bytes stay on local disk or in a private S3 bucket, and `/media/*` routes verify editor access and a live entry link before serving bytes. Deleting an attachment or replacing or clearing an uploaded cover retires the old file immediately; files unlinked by deleting an entry are scheduled for cleanup after one day so undo can restore them.
- **External interface tables (`schema.ts`):** `external_idempotency` holds 24-hour creation receipts. Each receipt references its trip, including receipts for `trip.create`. `external_rate_buckets` holds request counts. Browser and external trip creation share one limit of 10 trips per network peer per hour.
- **Sign-in and external grant tables (`identity-schema.ts`, `grants-schema.ts`):** `auth_accounts` (keyed by OIDC issuer and subject), `auth_sessions`, `auth_login_attempts`, `auth_oauth_clients`, `auth_external_grants` (OAuth grants and API keys), `auth_oauth_codes`, and `auth_oauth_tokens`.

## Trip document and real-time collaboration

- A trip has fixed dates, one IANA time zone, an ordered list of items, and a planning inbox. `app/src/features/trip/model.ts` validates trips and their items (`place`, `note`, `reservation`, `lodging`, `transport`). `app/src/features/expense/` handles tripmates, shared expenses, payments, and balances. The server gets exchange rates from `FRANKFURTER_URL`.
- **Single Yjs boundary:** `app/src/features/collaboration/document.ts` is the sole interface to the Yjs document. Yjs is the source of truth for live mutable trip content and resolves concurrent edits; `use-trip-document.ts` synchronizes React views without copying trip state into a second client store. PostgreSQL persists the binary document durably.
- **Alternatives:** The trip stores one copy of each item's details. An option can give that item its own date, time, duration, order, arrival mode, and lodging schedule. An item cannot occur twice on the same route. A choice can belong to a parent option. Selecting a nested option also selects its parents, without changing unrelated choices. Browsing changes only the route in the open page.
- **Linked expenses:** An expense belongs to the item, not to a route. If its date follows the item, the date becomes fixed when the item enters an alternative. Removing the last scheduled use of the item moves it to the inbox and keeps its expense link.
- **Sync lifecycle:** Each trip ID maps to one Hocuspocus document name. `/sync` accepts a connection only when the trip exists and is `active`; when sign-in is configured, the connection also requires a valid browser session. Anonymous itinerary views render read-only data without attaching to the shared Yjs document.
- **Storage:** Browser edits reach the live document first. Hocuspocus writes them to PostgreSQL in batches. Direct server mutations wait until PostgreSQL saves the active document. If a save fails, the web process keeps the live document and tries the save again. A process failure can still discard unsaved changes.
- **Hard deletion:** The web process marks the trip `deleting`, closes its live `/sync` connections, and deletes the trip. PostgreSQL also deletes the document, cached preview image, and creation receipts for the trip, and detaches its `entry_files` rows (`trip_id = NULL`) to revoke file access immediately. A delayed write cannot restore the trip. Startup cleanup finishes interrupted deletions and removes expired receipts, and periodic cleanup also purges detached and expired entry files.

## Access modes and authentication

PaceNotes supports two deployment access modes (`app/src/features/auth/`):

- **Link-only mode (default):** With `PACENOTES_AUTH_*` and `PACENOTES_OIDC_*` unset, the capability URL `/trips/<id>` grants view, edit, share, and delete access in the browser (and serves as the JSON-RPC bearer credential when external access is enabled).
- **Sign-in mode (OIDC configured):** A confidential OpenID Connect web client authenticates users into browser sessions required for editing, `/sync`, account settings (`/auth/account`), anonymous-view toggles, and hard deletion. Trips default to private; an editor may enable read-only anonymous itinerary viewing (all options, itinerary notes, and the map, excluding uploaded images, attachments, booking references, tripmates, expenses, and the live Yjs document). External API/MCP callers must present a PaceNotes OAuth token or API key. Account and consent pages render native HTML (`grant-pages.server.tsx`), submit key mutations with `fetch`, and keep consent pages script-free.

## Opt-in external interfaces

All external interfaces stay disabled unless `PACENOTES_EXTERNAL_ENABLED=true`. When enabled, the Nitro process serves JSON-RPC v1 at `/api/v1/rpc`, SSE notices at `/api/v1/events`, JSON-RPC WebSocket at `/api/v1/ws`, the OpenRPC document at `/api/v1/openrpc.json`, and MCP at `/mcp`.

- JSON-RPC over HTTP or WebSocket and MCP use the same service, `app/src/features/external/service.server.ts`. It checks input with Zod, compares record versions, writes to the shared Hocuspocus document, and returns the saved data. There is no second live copy of the trip.
- **Idempotency and events:** Record creation writes the record and its receipt in one Yjs transaction. The server marks the PostgreSQL claim complete only after it saves that document. An exact retry can recover the response from the receipt. Event listeners observe live changes, including browser edits, and send changed record IDs over SSE, WebSocket, and MCP without replay. A notice is not proof that PostgreSQL saved the change.
- `app/openrpc.json` describes the API methods. The build runs `check:openrpc` to check that the contract still matches the server. See the clients for [TypeScript](../app/src/sdk/README.md), [Python](../sdk/python/README.md), and [Rust](../sdk/rust/README.md) for working examples.

## Providers, routing, and time zones

- **Google Maps Platform (`app/src/features/google/`):** Supplies place search, transient place fields, maps, and default route legs. PaceNotes persists only Google Place IDs (and, for a chosen place photo, its index in the photo list); names, addresses, coordinates, reviews, photos, and route data remain transient.
- **Public transport in Japan (`app/src/features/routing/`):** With `MOTIS_URL` (external) or `MOTIS_DATA_DIR` (managed), PaceNotes tries MOTIS when both places have the country code `JP`. Managed routing prepares schedules in a background worker and runs MOTIS on loopback. MOTIS receives coordinates, not country codes, plus the transit mode, stop search radius and optional departure time. The browser uses Google walking directions to check connections against MOTIS departures. Google supplies the entire route if MOTIS is off or no itinerary works.
- **Time zone rules (`app/src/features/trip/model.ts`):** Saved item times are evaluated in the trip's IANA time zone. Missing daylight-saving times (spring-forward gaps) are rejected, and duplicated times (fall-back overlaps) require an explicit earlier or later disambiguation.

## Client delivery and bundle boundaries

The client keeps the map behind a lazy boundary (`app/src/components/places/TripMap.tsx`) so the initial planner graph never statically imports it. Build-time checks (`app/scripts/check-bundle-size.mjs`) enforce compressed JavaScript budgets:

- Initial application shell: `< 150 KiB`
- Planner route after shell (both with native `Temporal` and with the conditional `temporal-polyfill` fallback): `< 250 KiB`
- Lazy map chunk after planner: `< 50 KiB`
