# External API and MCP

PaceNotes exposes a JSON-RPC v1 API, a Remote MCP server, a local MCP stdio proxy, and source-only SDKs in TypeScript, Python, and Rust. External access is off by default. Read [deployment](deployment.md) for Google provider keys, reverse-proxy routing, and rate limits.

## Make your first call

1. **Enable external access on the web process.** Set `PACENOTES_EXTERNAL_ENABLED=true`. If you plan to call `place.search` or `trip.create` without an explicit `timeZone`, also configure `GOOGLE_MAPS_SERVER_API_KEY`.
2. **Choose your credentials.**
   - **Sign-in enabled:** Sign in at `/auth/account` and create a named API key (copy the secret when it appears), or obtain an OAuth access token via browser PKCE.
   - **Sign-in disabled:** Use the trip ID itself as the bearer token for trip calls, and omit `Authorization` for bootstrap calls (`trip.create` and `place.search`).
3. **Read a trip snapshot.** Send a JSON-RPC 2.0 `POST` request to `/api/v1/rpc`.

   With sign-in enabled:

   ```sh
   curl -sS "$PACENOTES_URL/api/v1/rpc" \
     -H 'Content-Type: application/json' \
     -H "Authorization: Bearer $PACENOTES_API_KEY" \
     -H "X-PaceNotes-Trip-Id: $PACENOTES_TRIP_ID" \
     --data '{"jsonrpc":"2.0","id":1,"method":"trip.read","params":{"select":{"kind":"snapshot"}}}'
   ```

   With sign-in disabled, send `-H "Authorization: Bearer $PACENOTES_TRIP_ID"` and omit `X-PaceNotes-Trip-Id`.
4. **Search for a place or create a trip.** Neither `place.search` nor `trip.create` needs `X-PaceNotes-Trip-Id`. If sign-in is on, still send your bearer token. For `trip.create`, supply `idempotencyKey`, `startDate`, `endDate`, and `destination.placeId`. You can also supply an IANA `timeZone`.

## Use clients safely

- **Protect secrets and URLs.** Use HTTPS outside a local machine. Keep trip IDs, credentials, headers, tool arguments, and resource URIs out of logs, query strings, and public issues.
- **Check JSON-RPC error payloads, not HTTP status alone.** A JSON-RPC error can return a non-2xx HTTP status; always parse the JSON-RPC envelope.
- **Send versions on writes and handle conflicts.** Pass the record's `expected` version on updates and removals, and `orderExpected` on `item.move`. On `CONFLICT` (`-32009`), inspect `data.current` and `data.version` (both `null` if removed) before deciding how to merge.
- **Retry a trip or record creation with the same key.** Generate a new `idempotencyKey` for each creation. Use a cryptographically random UUID v4, for example `crypto.randomUUID()`. Keep this key secret. If you do not receive a response or the save fails, send the same key and input. Without sign-in, a retry of `trip.create` can recover the trip URL even after a network change. **Do not retry unconfirmed Gohan publications.** Check the restaurant first.
- **Handle daylight-saving ambiguities explicitly.** If an item time falls on a repeated clock time, the server returns `INVALID_PARAMS` (`-32602`) with both offsets in `data.offsets`. Retry with `timeChoice: "earlier"` or `"later"`.
- **Acknowledge overpayments explicitly.** A payment above the outstanding balance requires `acknowledgeOverpayment: true`.
- **Use authenticated transports for live notices.** In browsers, use `fetch` (not `EventSource` or browser `WebSocket`, which cannot send auth headers) against `GET /api/v1/events`. Native clients can use `GET /api/v1/events` or `/api/v1/ws` with the same headers as an RPC call.
- **Subscribe before you read a snapshot.** Live streams do not replay missed notices. On each connection, start the listener first. Then call `trip.read` with the `snapshot` selector. Keep all notices that arrive during the read and process them after you apply the snapshot.
- **Revoke credentials at `/auth/account`.** Revoking an API key or OAuth grant immediately stops new requests and closes active streams. Signing out of the browser does not revoke independent API keys.

## Connect with Remote MCP or the local stdio proxy

### Remote MCP

1. Connect to `https://YOUR-HOST/mcp` with Streamable HTTP. This single endpoint replaces the separate creation and trip URLs. Do not add a trip ID to the path or query string.
2. If sign-in is enabled, supply an API key or use browser OAuth. The `401` response gives the resource metadata URL in `WWW-Authenticate`. Interactive clients register and use the authorization code flow with PKCE.
3. For browser clients, add the exact client origin to `PACENOTES_EXTERNAL_ALLOWED_ORIGINS`. Server clients without an `Origin` header do not need an entry.

`tools/list` returns the tools available to the current credential. Omit `tripId` for `trip.create`, `place.search` and account-wide Gohan calls. For trip tools, including `gohan.nearItem`, set `arguments.tripId` to the `id` from `trip.create` or the ID in a trip link. You can use different trips on the same connection. For example, use these `tools/call` parameters to read a trip:

```json
{
  "name": "trip.read",
  "arguments": {
    "tripId": "AbCdEfGhIjKlMnOpQrStUvWx",
    "select": { "kind": "snapshot" }
  }
}
```

For `tools/call`, check `result.isError` before you read `result.structuredContent`. If `isError` is `true`, parse `result.content[0].text` as JSON. It contains `code`, `message`, and optional `data`. For example, a version conflict has code `-32009` and includes the current record and version. Unknown tools and malformed requests return a JSON-RPC `error` instead.

### Local stdio proxy (`pacenotes-mcp`)

1. Download the release executable for your platform (`SHA256SUMS` is attached to tagged releases) and verify its checksum before use.
2. Configure your MCP host to run `pacenotes-mcp` with these environment variables:
   - `PACENOTES_MCP_BASE_URL`: your HTTPS server origin, **not** a trip URL (HTTP is supported only on loopback).
   - `PACENOTES_API_KEY` (optional): an API key from `/auth/account` passed through your host's secret environment settings for unattended use. An invalid key does not fall back to browser login.
3. Without `PACENOTES_API_KEY`, a server that requires OAuth opens sign-in and consent in your default browser. Keep the proxy running on the same machine as the browser so the loopback callback can reach it.
4. **Only if you accept plaintext storage** when no OS credential store is available, set `PACENOTES_MCP_ALLOW_PLAINTEXT=1` to enable a private file fallback (`~/.pacenotes-mcp/` on Unix, `.pacenotes-mcp` in your Windows user profile) and protect backups of that directory.
5. To forget local authorization, stop all proxies for that server and run `pacenotes-mcp --logout` with `PACENOTES_MCP_BASE_URL` set (no trip ID or plaintext opt-in is needed). If the OS store is locked, unlock it and repeat. Logout does not unset `PACENOTES_API_KEY` or revoke a server grant; revoke access at `/auth/account`.

The proxy connects to `/mcp`. Set `tripId` in the tool arguments as for Remote MCP. If you upgrade, remove `--bootstrap`, `PACENOTES_MCP_BOOTSTRAP`, and `PACENOTES_MCP_TRIP_ID` from your host configuration.

Run `pacenotes-mcp --help` for usage. To build locally:

```sh
pnpm --dir app build:mcp-cli --target=bun-linux-x64 --outfile=dist/pacenotes-mcp-linux-x64
```

## Choose a source SDK

No SDK is published to a package registry. Each client speaks JSON-RPC v1, keeps no second trip state store, and does not open a browser or store refresh tokens. Pass a raw API key, an OAuth access token, or a function that returns the current token.

Example in Node:

```ts
const client = createPaceNotesClient({
  baseUrl: "https://trips.example.com",
  tripId,
  credential: () => getCurrentAccessToken(),
});
```

- **TypeScript:** Import `createPaceNotesClient` from `app/src/sdk/index.ts` for HTTP RPC and SSE (`subscribeChanges`). Node clients can also import `subscribeNodeWebSocket` from `app/src/sdk/node.ts` with the app's exact `ws` dependency. Both subscriptions call `onRefetch` with a full snapshot before they deliver notices on each connection. See [TypeScript SDK](../app/src/sdk/README.md).
- **Python (3.11+):** Install `./sdk/python` from source. Use `async with PaceNotesClient(base_url, trip_id) as client`. Pass `on_snapshot=callback` to `client.events(transport="sse", on_snapshot=callback)` or use `transport="websocket"`. The client does not retry writes. See [Python SDK](../sdk/python/README.md).
- **Rust:** Add `sdk/rust` as a path dependency and enable `reqwest` (Tokio) or `cyper` (Compio, polling driver; your application supplies the Compio runtime). For SSE, use `client.subscribe_with_snapshot(on_snapshot, on_change)`. For WebSocket, use `socket.call::<TripRead>` on the same socket that receives notices. See [Rust SDK](../sdk/rust/README.md).

Build any custom client against `app/openrpc.json`, not the browser's transient map data.

---

## Reference

### Runtime model and limits

- **Trip storage and durability:** The API and MCP return success for a trip write only after PostgreSQL saves it for an active trip. A live change notice can arrive before the save. If the save fails, the server keeps the live changes in memory and tries to save them again. An error does not mean that the server reversed the change. Retry a trip record creation with the same key and input. For other trip writes, read the record and its version again before you retry.
- **No hard deletion:** External API and MCP interfaces do not offer hard trip deletion.
- **Trip limits:** 30 days, 500 places, and 10 editors per trip.
- **Google Places data:** Trip reads return only saved Google Place IDs, never transient Google names or coordinates. `trip.create` without an explicit `timeZone` reads `timeZone.id` via Google Place Details (New) using the server-only key, which can incur a paid Pro SKU charge; set Google project quotas and billing alerts. `place.search` also requires the server-only Places key.

### Endpoints and API versions

| Interface | Path | Protocol / Version | Browser Origin policy |
| --- | --- | --- | --- |
| JSON-RPC HTTP | `POST /api/v1/rpc` | JSON-RPC 2.0, API v1 (`1.0.0`) | Allows cross-origin fetch |
| Live notices (SSE) | `GET /api/v1/events` | SSE (`trip.changed`), API v1 | Allows cross-origin fetch |
| Live RPC & notices (WS) | `GET /api/v1/ws` | JSON-RPC 2.0 over WebSocket, API v1 | Enforces `PACENOTES_EXTERNAL_ALLOWED_ORIGINS` |
| Wire contract | `GET /api/v1/openrpc.json` | OpenRPC `1.3.2`, contract `1.0.0` (`app/openrpc.json`) | Allows cross-origin fetch |
| Remote MCP | `/mcp` | MCP `2026-07-28` and `2025-11-25` | Enforces `PACENOTES_EXTERNAL_ALLOWED_ORIGINS` |

Python and Rust SDKs target API major version 1 and can release on separate schedules.

### JSON-RPC authentication modes and headers

| Server mode | Call scope | `Authorization` header | `X-PaceNotes-Trip-Id` header |
| --- | --- | --- | --- |
| Sign-in enabled | Trip calls & streams | `Bearer <OAuth access token or API key>` | `<tripId>` |
| Sign-in enabled | Bootstrap (`trip.create`, `place.search`) | `Bearer <OAuth access token or API key>` | Omit |
| Sign-in enabled | Account-wide Gohan calls | `Bearer <OAuth access token or API key>` with a connected Gohan account | Omit |
| Sign-in disabled | Trip calls & streams | `Bearer <tripId>` | Omit |
| Sign-in disabled | Bootstrap (`trip.create`, `place.search`) | Omit | Omit |

- **OAuth discovery:** On sign-in-enabled servers, an unauthenticated `401` response includes a `WWW-Authenticate` header pointing to the server's resource metadata URL. The OAuth resource is the server origin, not the trip URL.
- **Credential scope:** With an API key or OAuth grant, callers can perform all external operations on any trip whose URL or ID they know, including writes.
- **Credential lifetimes:** API keys expire after 90 days by default. OAuth access tokens expire after 15 minutes. OAuth refresh tokens rotate and expire after 30 days without use.

### JSON-RPC v1 methods and selectors

Every field is defined in `app/openrpc.json`.

- **Bootstrap methods** (no trip ID): `trip.create`, `place.search`.
- **Read method:** `trip.read`
  - Selectors: `snapshot`, `items`, `item`, `alternatives`, `tripmates`, `tripmate`, `expenses`, `expense`, `payments`, `payment`, `finance`.
  - `snapshot` returns trip settings, `days`, `order`, `items`, `friends`, `expenses` and `settlements`. The order and items reflect the selected or displayed route. The ledger always covers the whole trip.
  - `alternatives` returns all choices, options, placements and shared items, including routes that are not selected.
  - List selectors accept `limit` (up to `100`) and an opaque `cursor`, returning `records` and `nextCursor`.
  - `finance` returns computed balances and suggested payments, not a money transfer.
- **Mutation methods:**
  - Trip: `trip.update`, `trip.setDates`, `trip.changeCurrency`
  - Alternatives: `alternatives.update`
  - Items: `item.create`, `item.update`, `item.move`, `item.reorder`, `item.remove`
  - Tripmates: `tripmate.create`, `tripmate.update`, `tripmate.remove`
  - Expenses: `expense.create`, `expense.update`, `expense.remove`
  - Payments: `payment.create`, `payment.update`, `payment.remove`

### Gohan restaurants

When you connect Gohan, all your active API keys and authorized OAuth apps can read private reviews and photos, edit your wishlist and add restaurants as you. Disconnecting Gohan stops this access without revoking those credentials. A trip link alone never grants Gohan access. Only `gohan.nearItem` needs a trip ID.

- **Search and read:** `gohan.search` accepts `query`, `genre`, `verdict`, `wanted:true` for your wishlist, an exact Google `placeId`, and `near: {lat, lng, radiusMeters}`. `gohan.nearItem` takes `itemId`, optional `displayed`, the same text and wishlist filters, and optional `radiusMeters`. If the stop is not in the catalog, locating it requires its Google Place ID and a server Places key. Nearby searches default to 1,000 meters and sort by straight-line distance. Both methods return `places` and `nextCursor`; pass the cursor with the same filters for the next page. `gohan.get` takes the restaurant's Gohan `id` and returns details and reviews.
- **Listings and wishlist:** `gohan.add` publishes a listing or returns an existing match unchanged. `gohan.setWanted` sets the connected user's wishlist status. To post a review or photos, open the restaurant's `url` in Gohan.

To add a match to a trip, use `item.create` or `item.update` with `place: {placeId}` and `gohanUrl` from the result's `url`. The link is visible to everyone who can view the itinerary. Do not copy private Gohan details into the trip. Set `gohanUrl: null` to unlink it. Changing the Google Place ID clears the old link unless you replace it.

### Read and edit alternatives

These methods work the same over HTTP, WebSocket and MCP. For MCP, include `tripId` in the arguments as usual. Reading a different route never selects it for the trip.

1. Call `trip.read` with `{"select":{"kind":"alternatives"}}`. The result is `{kind:"alternatives", choices, items, order, version}`. Each choice has a `dayId` anchor, a `selectedId`, an optional parent option (`parentOptionId` is `null` at the top level), and named options with notes and placements. A placement holds an item's own day, time, daylight-saving choice, duration, lodging dates and departures, travel mode and position for that option. An option can span days or be empty. Shared item records have `dayId:null` while placed in options; they are **not** in the inbox. Use the placements or a route read for scheduling.
2. Read `snapshot`, `items` or `item` with a top-level `displayed` map from choice ID to option ID. For example, `{"select":{"kind":"snapshot"},"displayed":{"train":"late","visit":"short"}}` shows the late train and the short visit nested under it. Include the parent choices to reach a nested route. Omitted choices use the trip selection. A hidden item is absent from lists and returns `NOT_FOUND` on an individual read.
3. Pass the same `displayed` and the returned record and order versions to `item.update`, `item.move`, `item.reorder` or `item.remove`. Even identical linked schedules can have different versions. Reorder only the IDs returned in that route's snapshot. `item.create` adds a common item unless you supply `optionId` and a scheduled day; that option and its ancestors then determine the route for the creation result. Keep both `optionId` and `displayed` unchanged on retries.
4. Call `alternatives.update` with `expected` from the alternatives read and **one** `change`. The result is another full alternatives read. Its version covers all choices, items and order, so read again after item writes. On a conflict, inspect the current data before retrying. Unlike `item.create`, this method uses `expected` and caller-supplied IDs, not an idempotency key.

Choose distinct IDs of 1 to 64 characters. Names can have 1 to 120 characters, and an option note can have up to 4,000 characters.

For example, to put an existing morning train in its own option, then add another departure with linked details, send these two `change` values in separate calls. Use the first result's `version` as the second `expected`:

```json
{"kind":"create","id":"train","name":"Morning train","dayId":"2027-11-07","optionId":"early","optionName":"Early","itemIds":["train-ride"]}
```

```json
{"kind":"addOption","choiceId":"train","optionId":"late","name":"Late","copyFromId":"early"}
```

Read `{"select":{"kind":"item","id":"train-ride"},"displayed":{"train":"late"}}`, then pass its version as `expected` to `item.update` with the same `id`, `displayed` and `{"startTime":"10:30"}` as `patch`. The early time stays unchanged. Edits to title, details, place, booking or transport affect **all** linked options. PaceNotes does not shift other times automatically.

| `change.kind` | Arguments and effect |
| --- | --- |
| `create` | `id`, `name`, `dayId`, `optionId`, `optionName`, `itemIds`, optional `parentOptionId`. Move common or parent entries into the first, selected option. |
| `addOption` | `choiceId`, `optionId`, `name`, optional `note` and `copyFromId`. Start empty or copy a linked schedule including selected descendants. |
| `editChoice`, `editOption` | `choiceId` and `name`, or `optionId`, `name` and `note`. Anyone with access to the itinerary can read all options and their notes. |
| `select` | `optionId`. Select this option and its ancestors for the whole trip. |
| `assign` | `optionId`, `itemId`, optional `fromOptionId` for a source option, `dayId` to schedule an inbox entry or change the day, and `newId` for an independent copy instead of a link. If the time repeats on the new day, include `timeChoice: "earlier"` or `"later"` in `change`. |
| `remove` | `optionId` and `itemId`. Remove one placement. The last removal returns the item to the inbox. Use this instead of moving a linked item to `dayId:null`. **`item.remove` deletes the item everywhere.** |
| `removeOption` | `optionId`. Remove the option and its children. If selected, use the next option or the preceding one at the end. A sole remaining option becomes part of its parent route, keeping its nested choices. |
| `collapse` | `choiceId`. Keep the selected route through this choice and its descendants. Unused entries return to the inbox. |

Expenses are real records, not estimates per option. An expense linked to an option item appears once even if the item is hidden. With `followsItemDate:true`, `expense.create` and `expense.update` use the item's day on the selected or `displayed` route (the first placement if hidden), then store that date with `followsItemDate:false` so changing routes cannot move it.

### Write, concurrency, and time rules

- **Idempotency:** Each create method needs an `idempotencyKey` of 16 to 128 characters from `A-Z`, `a-z`, `0-9`, `_`, and `-`. For 24 hours, an exact retry returns the original result. A retry with different input returns `CONFLICT` (`-32009`). Use the same credential for a signed-in retry of `trip.create`. Deleting a trip also removes all its receipts.
- **Anonymous `trip.create`:** Use a random UUID v4 or a random key of 32 to 128 characters. The server rejects short or repetitive keys. Update older clients before they create new trips. A receipt from an older server still requires the original network address until the receipt expires.
- **Optimistic concurrency:** Each editable record carries a `version`. Mutations require `expected`; `item.move` also requires `orderExpected`. Unrelated record changes do not make an item version stale. A stale write returns `CONFLICT` (`-32009`) with `data.current` and `data.version` (both `null` if the record was removed).
- **Domain constraints:** A tripmate can be removed only if no financial record references it. Removing an item keeps any attached expense and clears its item link. A payment above the outstanding amount requires `acknowledgeOverpayment: true`.
- **Time zones:** Item times use the trip's IANA time zone. Daylight-saving gaps are invalid. Ambiguous repeated times return `INVALID_PARAMS` (`-32602`) with both offsets in `data.offsets`; supplying `timeChoice: "earlier"` or `"later"` persists that choice with the item. Changing the trip time zone preserves local clock times and revalidates them.

### JSON-RPC error codes

| Code | Name | Meaning |
| ---: | --- | --- |
| `-32700` | Parse error | Malformed JSON request |
| `-32602` | `INVALID_PARAMS` | Invalid parameters, DST gap, or ambiguous time (`data.offsets`) |
| `-32003` | `FORBIDDEN` | Forbidden access |
| `-32004` | `NOT_FOUND` | Missing trip or record |
| `-32009` | `CONFLICT` | Stale version (`data.current`, `data.version`) or mismatched idempotency reuse |
| `-32029` | `RATE_LIMIT` | Rate limit exceeded |
| `-32052` | `PROVIDER_UNAVAILABLE` | Upstream provider unavailable |

### Live notice payload and reconnect rules

- **Notice shape (`trip.changed`):** Boolean flags `trip`, `order` and `alternatives`, plus arrays of changed IDs in `items`, `tripmates`, `expenses`, and `payments`. Full records are not included. The order and item IDs describe the selected route, including items entering or leaving it. If `alternatives` is true, refresh the alternatives read and any separately displayed route, even when `items` is empty. Older servers omit this flag; treat it as false.
- **No replay:** Subscribe first on every connection. For SSE, wait for the successful `text/event-stream` response before you request the snapshot over HTTP. For WebSocket, send `trip.read` on the same socket. A separate HTTP request can return before the socket listener is ready.

### MCP protocol and local proxy details

- **MCP `2026-07-28`:** Supports `server/discover`, tools, resources, and `subscriptions/listen`. Discovery, list, and resource read results have `ttlMs: 0` and `cacheScope: "private"`. Do not share these results between clients. Set `notifications.resourceSubscriptions` to the list of change URIs. Wait for `notifications/subscriptions/acknowledged` before you request the snapshot. The server sends `notifications/resources/updated` with the URI of the trip that changed.
- **MCP `2025-11-25`:** Use `initialize` to get a session ID. Wait for both `resources/subscribe` and the GET event stream before you request the snapshot. The stdio proxy waits for the stream before it confirms the subscription. A session expires after 30 minutes without a request.
- **Lost subscriptions:** The stdio proxy exits with status `1` if a notification stream ends unexpectedly or the server rejects an expired session. Restart the proxy, subscribe again, and read a new snapshot. To stop only the subscription, use `notifications/cancelled` for `2026-07-28` or `resources/unsubscribe` for `2025-11-25`.
- **Change resource:** `resources/templates/list` gives the template `pacenotes://trip/{tripId}/changes`. Replace `{tripId}` with the trip ID. Use this URI for reads and subscriptions. The resource holds the most recent changed IDs while a listener is active. Each stream or session supports up to 32 trips. `resources/list` is empty because PaceNotes does not list private trips.
- **Release binaries (unsigned, with `SHA256SUMS`):** `pacenotes-mcp-linux-x64`, `pacenotes-mcp-macos-x64`, `pacenotes-mcp-macos-arm64`, `pacenotes-mcp-windows-x64.exe`.
- **Proxy credential storage:** Access tokens stay in memory only. Refresh tokens are cached per server in macOS Keychain, Linux Secret Service, or Windows Credential Manager; if unavailable, they stay in memory unless `PACENOTES_MCP_ALLOW_PLAINTEXT=1` is set (which falls back to `~/.pacenotes-mcp/` or `%USERPROFILE%\.pacenotes-mcp`).

| Proxy environment variable | Purpose |
| --- | --- |
| `PACENOTES_MCP_BASE_URL` | Required. HTTPS server origin (HTTP on loopback only), never a trip URL. |
| `PACENOTES_API_KEY` | Optional API key for unattended use. Does not fall back to browser login on failure. |
| `PACENOTES_MCP_ALLOW_PLAINTEXT` | Optional `1` opt-in for private plaintext refresh-token fallback. |
