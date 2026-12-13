# External API and MCP

External access is off by default. Set `PACENOTES_EXTERNAL_ENABLED=true` on the web process to enable JSON-RPC v1 and MCP. Use HTTPS outside a local machine. Keep trip IDs and credentials out of logs, query strings, and public issues. These interfaces do not offer hard trip deletion.

The server keeps live content in Yjs and stores it in PostgreSQL. An API write is complete when the live document accepts it. It does not wait for a PostgreSQL flush. Limits are 30 days, 500 places, and 10 editors per trip. Read [deployment](deployment.md) for provider keys and rate limits.

## JSON-RPC v1

Send one JSON-RPC 2.0 request to `POST /api/v1/rpc`. With sign-in enabled, send an OAuth access token or API key in `Authorization: Bearer` and select a trip with `X-PaceNotes-Trip-Id`. `trip.create` and `place.search` need a credential but not a trip ID. With sign-in disabled, use the old format instead: send `Authorization: Bearer <tripId>` for trip calls and no credential for bootstrap calls. Read the contract at `GET /api/v1/openrpc.json`. Its source is `app/openrpc.json`.

```sh
curl -sS "$PACENOTES_URL/api/v1/rpc" \
  -H 'Content-Type: application/json' \
  -H "Authorization: Bearer $PACENOTES_API_KEY" \
  -H "X-PaceNotes-Trip-Id: $PACENOTES_TRIP_ID" \
  --data '{"jsonrpc":"2.0","id":1,"method":"trip.read","params":{"select":{"kind":"snapshot"}}}'
```

`trip.create` needs `idempotencyKey`, `startDate`, `endDate`, and `destination.placeId`. An optional `timeZone` overrides the time zone from Google Place Details. Without it, the server reads `timeZone.id` with the server-only Places API (New) key. A server key is also needed for `place.search`. Google Place Details time zone data can incur a paid Pro SKU charge. Set Google project quotas and billing alerts. The server returns only saved Place IDs in trip reads, not transient Google names or coordinates.

A snapshot contains `days`, `order`, `items`, `friends`, `expenses`, and `settlements`, plus trip settings. These are saved records, not a derived day view. `trip.read` also accepts `items`, `item`, `tripmates`, `tripmate`, `expenses`, `expense`, `payments`, `payment`, and `finance` selectors. List selectors accept `limit` up to 100 and an opaque `cursor`; the result has `records` and `nextCursor`. `finance` returns balances and suggested payments, not a money transfer.

Named changes are `trip.update`, `trip.setDates`, `trip.changeCurrency`, `item.create`, `item.update`, `item.move`, `item.reorder`, `item.remove`, `tripmate.create`, `tripmate.update`, `tripmate.remove`, `expense.create`, `expense.update`, `expense.remove`, `payment.create`, `payment.update`, and `payment.remove`. The OpenRPC contract defines every field. Creates need a caller-generated 16-128 character `idempotencyKey`. The server retains the result for 24 hours and returns it on a retry with the same input. A different input with the same key returns a conflict. A tripmate can be removed only if no financial record uses it. Item removal keeps an attached expense and clears its item link. A payment above the outstanding amount needs `acknowledgeOverpayment: true`.

Each edited record has a `version`. Send its `expected` version on a change. An item move also needs `orderExpected`. A stale write returns `CONFLICT` with `data.current` and `data.version`; a removed record returns null for both. Unrelated record changes do not make an item version stale. Times use the trip IANA time zone. A daylight-saving gap is invalid. An ambiguous time returns `INVALID_PARAMS` with both values in `data.offsets`; retry with `timeChoice: "earlier"` or `"later"`. This choice stays with the item. A time-zone change keeps local clock times and checks them again.

Errors use JSON-RPC codes `-32602` for invalid parameters, `-32003` for forbidden access, `-32004` for a missing trip or record, `-32009` for a conflict, `-32029` for a rate limit, and `-32052` for an unavailable provider. A malformed JSON request uses `-32700`. Do not use an HTTP status alone to identify a JSON-RPC error.

### Live notices

`GET /api/v1/events` sends SSE `trip.changed` events. Use `fetch`, not `EventSource`, to send the same headers as a trip RPC call. Native clients can set those headers on `/api/v1/ws` for JSON-RPC calls and notifications. Browser WebSocket cannot set them. Use HTTP and SSE in a browser. WebSocket checks the configured Origin allowlist; SSE allows cross-origin fetch. Do not put credentials or trip IDs in query strings.

A notice has `trip` and `order` flags and changed IDs in `items`, `tripmates`, `expenses`, and `payments`. It does not contain full records. There is no replay. After any disconnect, read a fresh snapshot and then listen again.

## Remote MCP

For creation and place search use `/mcp/v1/bootstrap`. For one trip use `/mcp/v1/trips/<tripId>`. With sign-in enabled, both require an API key or an OAuth access token. A `401` contains a `WWW-Authenticate` header with the server's resource metadata URL. Interactive clients discover the server, register, and use authorization code with PKCE in the browser. The OAuth resource is the server origin, not the trip URL. Keep the MCP URL private. Browser clients need an exact Origin in `PACENOTES_EXTERNAL_ALLOWED_ORIGINS`; server clients without an Origin do not.

For unattended access, sign in to `/auth/account` and create a named key. Copy the secret when it appears. Keys expire (90 days by default). Keys and grants permit all external operations on known trip URLs, not only read access. OAuth access tokens last 15 minutes. Refresh tokens rotate and expire after 30 days without use. Revoke a key or an OAuth grant from the account page to stop new requests and close its active streams. Signing out of the browser does not revoke independent keys.

The remote server supports MCP `2026-07-28` with `server/discover`, tools, resources, and `subscriptions/listen`. It also supports `2025-11-25` with `initialize`, a session ID, resource subscription, and GET SSE. Trip tools use the same names and JSON fields as JSON-RPC. The `pacenotes://trip/changes` resource holds the most recent changed IDs while a listener is active. Modern listeners first receive `notifications/subscriptions/acknowledged`, then `notifications/resources/updated`. Older clients use `resources/subscribe` and a session GET stream. A client without subscriptions can read the resource and call `trip.read` again. Do not use the change resource as a durable history.

### Local stdio client

Tagged releases attach unsigned standalone executables and `SHA256SUMS`:

- `pacenotes-mcp-linux-x64`
- `pacenotes-mcp-macos-x64`
- `pacenotes-mcp-macos-arm64`
- `pacenotes-mcp-windows-x64.exe`

Check the checksum before use. The executable bridges stdin/stdout JSON-RPC to a running PaceNotes server. It forwards both supported MCP versions and resource notices. Give your MCP host these environment variables for the proxy command:

- `PACENOTES_MCP_BASE_URL`: your HTTPS server origin, **not** a trip URL. HTTP is supported only on loopback.
- `PACENOTES_MCP_TRIP_ID`: the ID from a known trip URL. For trip creation and place search instead, set `PACENOTES_MCP_BOOTSTRAP=1` (or pass `--bootstrap`) and omit the trip ID.
- `PACENOTES_API_KEY`: optional. Supply a key from `/auth/account` through your host's secret environment settings for unattended use. An invalid key does not fall back to browser login.

Without a key, a server that requires OAuth opens sign-in and consent in your default browser. Keep the proxy running on the same machine as the browser so the loopback callback can reach it. The proxy discovers the server, registers a public client, and uses authorization code + PKCE. The browser sees the server origin, not the trip URL. A server that does not challenge the request needs no login.

Refresh tokens are cached per server in macOS Keychain, Linux Secret Service, or Windows Credential Manager. If unavailable, the proxy keeps the token in memory; the next process may need browser consent again. **Only if you accept plaintext storage**, set `PACENOTES_MCP_ALLOW_PLAINTEXT=1` to permit a fallback in your private `~/.pacenotes-mcp/` directory (`.pacenotes-mcp` in your Windows user profile). Protect backups of that directory. Access tokens stay in memory.

To forget local authorization, stop proxies for the server and run `pacenotes-mcp --logout` with `PACENOTES_MCP_BASE_URL` set. No trip ID or plaintext opt-in is needed to remove the cache. If the OS store is locked, unlock it and repeat. Logout does not unset an environment API key or revoke a server grant; use `/auth/account` to revoke access immediately.

Run `pacenotes-mcp --help` for usage. Example local build: `pnpm --dir app build:mcp-cli --target=bun-linux-x64 --outfile=dist/pacenotes-mcp-linux-x64`.

## Source SDKs

No SDK is published to a package registry. Each client uses JSON-RPC v1 methods and keeps no second trip state store.

Pass a raw API key, an access token, or a function that returns the current token. The SDK does not open the browser or store refresh tokens. For example, in Node:

```ts
const client = createPaceNotesClient({
  baseUrl: "https://trips.example.com",
  tripId,
  credential: () => getCurrentAccessToken(),
});
```

- TypeScript: import `createPaceNotesClient` from `app/src/sdk/index.ts`. Browser code uses HTTP calls and `subscribeChanges` with authenticated fetch SSE. Node code can import `subscribeNodeWebSocket` from `app/src/sdk/node.ts`; it has authenticated WebSocket calls and notices. Both refetch a full snapshot after reconnect. The Node entry needs the app's exact `ws` dependency.
- Python 3.11 or later: install `./sdk/python` from source. Use `async with PaceNotesClient(base_url, trip_id)` and named async methods, `events(transport="sse")`, or `events(transport="websocket")`. See [Python SDK](../sdk/python/README.md). It does not retry a write on its own.
- Rust: add `sdk/rust` as a path dependency. Enable `reqwest` for Tokio or `cyper` for Compio. The Cyper feature selects Compio's polling driver; the application supplies a Compio runtime. Both clients have named async methods, authenticated SSE, and native WebSocket calls and notices. See [Rust SDK](../sdk/rust/README.md).

Python and Rust use API major version 1 and can release on separate schedules. The OpenRPC document is the wire contract. Build a client against that contract, not the browser's transient map data.
