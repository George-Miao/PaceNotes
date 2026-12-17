# TypeScript SDK

Source-only TypeScript client for PaceNotes JSON-RPC v1. Import `createPaceNotesClient` from `app/src/sdk/index.ts` for browsers and Node, and `subscribeNodeWebSocket` from `app/src/sdk/node.ts` for Node WebSocket connections.

## Make your first call

1. **Enable external access on the server** by setting `PACENOTES_EXTERNAL_ENABLED=true`.
2. **Create a client.** On a server with sign-in configured, pass a raw API key, an OAuth access token, or a sync/async function returning the current token as `credential`. Pass `tripId` for trip operations, or omit `tripId` for bootstrap (`trip.create` and `place.search`).

   ```ts
   import { createPaceNotesClient, PaceNotesConflictError } from "./index";

   export function search(baseUrl: string, apiKey: string, query: string) {
     return createPaceNotesClient({ baseUrl, credential: apiKey }).place.search({ query });
   }

   export function tripClient(baseUrl: string, tripId: string, currentToken: () => Promise<string>) {
     return createPaceNotesClient({ baseUrl, tripId, credential: currentToken });
   }
   ```

3. **Read and update a trip:**

   ```ts
   const client = tripClient("https://trips.example.com", tripId, getCurrentAccessToken);
   const snapshot = await client.trip.read({ select: { kind: "snapshot" } });

   try {
     await client.trip.update({
       expected: snapshot.versions.trip,
       patch: { title: "Revised trip" },
     });
   } catch (error) {
     if (error instanceof PaceNotesConflictError) {
       // Merge using error.current and error.version before retrying.
     }
     throw error;
   }
   ```

4. **Subscribe to live changes:**
   - **Browser (fetch SSE):**

     ```ts
     const subscription = client.subscribeChanges({
       onRefetch(snapshot) {
         // Replace local view state with the fresh snapshot.
       },
       onChange(change) {
         // Refetch any changed records using the IDs in change.
       },
       onDisconnect(error) {
         // Surface or record disconnect status; do not log secrets.
       },
     });

     // Later:
     subscription.close();
     ```

   - **Node (native WebSocket):** Import `subscribeNodeWebSocket` from `./node` and pass the same `client` and callbacks. After `onRefetch` fires, you can also make RPC calls on the socket with `socket.call(method, params)`.

## Use the client safely

- **Use short-lived tokens in the browser.** Never embed a long-lived API key in browser code or log credentials, trip IDs, or request headers.
- **Pass raw tokens only.** Do not include a `Bearer ` prefix and do not pass a refresh token. Your application owns token acquisition, refresh, and storage.
- **Avoid browser `EventSource` and `WebSocket`.** Neither browser API can send the required authorization headers. Do not put credentials or trip IDs in query strings or WebSocket subprotocols; use `subscribeChanges` (fetch SSE) in browsers.
- **Use a trusted HTTPS origin and trusted `fetch`.** The SDK accepts HTTP only for `localhost`, `127.0.0.1`, or `[::1]`. If you pass a custom `fetch`, it must be trusted and honor `redirect: "error"`.
- **Handle write conflicts.** The SDK does not retry writes. Send `expected` for the record and `orderExpected` for an item move. Generate a new `idempotencyKey` with `crypto.randomUUID()` for each new record. Use the same key and input if you retry a creation. Handle `PaceNotesConflictError` before you retry.
- **Treat live notices as invalidation signals.** Do not keep a separate authoritative trip store. Stop subscriptions with `close()` when done.

---

## Reference

### Entry points and API version

- **Browser & Node entry:** `app/src/sdk/index.ts` (`createPaceNotesClient`, `PaceNotesClient`, `PaceNotesRpcError`, `PaceNotesConflictError`, `parseRpcResponse`, `parseTripChange`).
- **Node WebSocket entry:** `app/src/sdk/node.ts` (`subscribeNodeWebSocket`, plus re-exports of the client and error classes). Requires the app's exact `ws` dependency (`ws` `8.21.3` in `app/package.json`).
- **API version and paths:** Targets JSON-RPC 2.0 / PaceNotes API v1 (`app/openrpc.json`). Fixed paths relative to `baseUrl`'s origin: `/api/v1/rpc`, `/api/v1/events`, and `/api/v1/ws`. Redirects are rejected (`redirect: "error"` on fetch, `followRedirects: false` on `ws`).

### Authentication modes and headers

| Server mode      | `credential` option                            | `tripId` option     | `Authorization` header | `X-PaceNotes-Trip-Id` | Fetch request options                                                       |
| ---------------- | ---------------------------------------------- | ------------------- | ---------------------- | --------------------- | --------------------------------------------------------------------------- |
| Sign-in enabled  | Raw token or `() => string \| Promise<string>` | Provided            | `Bearer <token>`       | `<tripId>`            | `redirect: "error"`, `credentials: "omit"`, `referrerPolicy: "no-referrer"` |
| Sign-in enabled  | Raw token or `() => string \| Promise<string>` | Omitted (bootstrap) | `Bearer <token>`       | Omitted               | `redirect: "error"`, `credentials: "omit"`, `referrerPolicy: "no-referrer"` |
| Sign-in disabled | Omitted                                        | Provided            | `Bearer <tripId>`      | Omitted               | `redirect: "error"`                                                         |
| Sign-in disabled | Omitted                                        | Omitted (bootstrap) | Omitted                | Omitted               | `redirect: "error"`                                                         |

- **Token callback lifecycle:** The SDK calls the `credential` function before each HTTP request and each WebSocket handshake. This includes each new connection. A WebSocket snapshot uses the credential from that handshake. If the function fails, the SDK stops the operation. It does not use the trip link instead.

### Methods

All JSON-RPC v1 methods in [openrpc.json](../../openrpc.json) are exposed as typed namespaces plus generic `client.call(method, params, signal?)`:

- `client.trip`: `create`, `read`, `update`, `setDates`, `changeCurrency`
- `client.place`: `search`
- `client.gohan`: `search`, `nearItem`, `get`, `add`, `setWanted`. Requires a connected Gohan account. Only `nearItem` needs `tripId`.
- `client.alternatives`: `update`
- `client.item`: `create`, `update`, `move`, `reorder`, `remove`
- `client.tripmate`: `create`, `update`, `remove`
- `client.expense`: `create`, `update`, `remove`
- `client.payment`: `create`, `update`, `remove`

### Alternatives

`trip.read` normally returns the route selected for the trip. Read `alternatives` for every choice, option note, schedule placement, and canonical item. The alternatives `version` is the `expected` value for `alternatives.update`, which returns the same shape with the new version.

```ts
const routes = await client.trip.read({ select: { kind: "alternatives" } });
const choice = routes.choices.find((choice) => choice.parentOptionId === null);
const other = choice?.options.find((option) => option.id !== choice.selectedId);
if (choice && other) {
  // Read another route without changing the shared selection.
  const displayed = { [choice.id]: other.id };
  const route = await client.trip.read({ select: { kind: "snapshot" }, displayed });
  console.log("Items on this route:", route.snapshot.order.length);

  // Only this write changes the trip's selected route.
  await client.alternatives.update({
    expected: routes.version,
    change: { kind: "select", optionId: other.id },
  });
}
```

`displayed` maps choice IDs to option IDs. Include the ancestors of nested choices. Use the same `displayed` and the displayed snapshot's versions for item edits. Pass `optionId` to `item.create` to place a new item in that option. `item.remove` deletes everywhere; `alternatives.update` with `kind: "remove"` removes only one placement. `expense.create` and `expense.update` also accept `displayed` when linking to a scheduled item.

When `change.alternatives` is true, refetch the choices and any affected route, even if `change.items` is empty. The SDK reports `false` for notices from older servers without the flag.

### Reconnect and subscription rules

- **Snapshot on each connection:** The SDK waits for the server to attach the listener before it reads a full snapshot. `subscribeChanges` waits for the SSE response headers. `subscribeNodeWebSocket` sends `trip.read` on the same socket. The SDK calls `onRefetch` before it delivers any queued notices to `onChange`.
- **Backoff and no replay:** Streams have no replay. On disconnect, `onDisconnect(error)` is called and the client reconnects with exponential backoff from `1s` up to `30s`. Calling `close()` stops reconnecting and cancels active requests.
- **Node WebSocket calls:** `socket.call(method, params)` is available only after `onRefetch`. In-flight calls reject on disconnect or `close()` and are not retried.

### Errors

- **Invalid results:** HTTP and WebSocket calls reject results that do not match the method or the requested `trip.read` selector. To check a response yourself, call `parseRpcResponse(value, id, method, params)` with the original request details.
- **`PaceNotesRpcError`:** Thrown for JSON-RPC error responses (even when HTTP status is non-2xx). Exposes `code`, `message`, `data`, and `kind` (`"INVALID_PARAMS" | "FORBIDDEN" | "NOT_FOUND" | "CONFLICT" | "RATE_LIMIT" | "PROVIDER_UNAVAILABLE" | undefined`).
- **`PaceNotesConflictError`:** Subclass of `PaceNotesRpcError` for `-32009` (`CONFLICT`). Exposes `current` and `version` (both `null` if the record was removed).
- **Authentication failure (`401`):** HTTP `401` throws `Error("PaceNotes authentication required (401)")` before parsing a JSON-RPC body.

See [External API and MCP](../../../docs/external-api.md) for full protocol, versioning, and error rules.
