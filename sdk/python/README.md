# PaceNotes Python SDK

Source-only async Python SDK (`pacenotes-sdk`) for PaceNotes JSON-RPC v1. Requires Python 3.11 or later. This package is not published to a package registry.

## Make your first call

1. **Install from this source tree** and ensure `PACENOTES_EXTERNAL_ENABLED=true` is set on the PaceNotes server:

   ```sh
   python -m pip install ./sdk/python
   ```

2. **Read and update a trip.** In the examples below, `PACENOTES_CREDENTIAL` is an application environment variable, not an SDK default. On a server with sign-in configured, pass a raw API key, an OAuth access token, or a sync/async zero-argument token function (for example `credential=token_store.current_token`).

   ```python
   import asyncio
   import os

   from pacenotes import ConflictError, PaceNotesClient

   BASE_URL = os.environ["PACENOTES_URL"]
   TRIP_ID = os.environ["PACENOTES_TRIP_ID"]
   CREDENTIAL = os.environ.get("PACENOTES_CREDENTIAL")


   async def main() -> None:
       async with PaceNotesClient(BASE_URL, TRIP_ID, credential=CREDENTIAL) as client:
           read = await client.trip_read({"select": {"kind": "snapshot"}})
           assert read["kind"] == "snapshot"
           version = read["versions"]["trip"]
           try:
               await client.trip_update({
                   "expected": version,
                   "patch": {"title": "Revised trip"},
               })
           except ConflictError as error:
               # Decide how to merge using the current saved record and version.
               current_record = error.current
               current_version = error.version

           # A native WebSocket JSON-RPC call uses the same method and params.
           items = await client.trip_read(
               {"select": {"kind": "items"}}, transport="websocket"
           )
           assert items["kind"] == "items"


   asyncio.run(main())
   ```

3. **Bootstrap a new trip (`place_search` and `trip_create`).** Omit `trip_id`, and keep `credential=` on a sign-in-enabled server:

   ```python
   import secrets

   async def create_trip() -> None:
       async with PaceNotesClient(BASE_URL, credential=CREDENTIAL) as client:
           places = await client.place_search({"query": "Kyoto"})
           result = await client.trip_create({
               "idempotencyKey": secrets.token_urlsafe(32),
               "startDate": "2026-11-01",
               "endDate": "2026-11-03",
               "destination": {"placeId": places["places"][0]["placeId"]},
           })
           # Store result["id"] securely and select it on a trip client.


   asyncio.run(create_trip())
   ```

4. **Subscribe before you read a live snapshot.** Set `on_snapshot` so the client gets a fresh snapshot after the server subscribes. Use the imports and settings from step 2.

   ```python
   from pacenotes import TransportError
   from pacenotes.types import SnapshotRead


   def show_snapshot(read: SnapshotRead) -> None:
       print("Trip days:", len(read["snapshot"]["days"]))


   async def watch() -> None:
       async with PaceNotesClient(BASE_URL, TRIP_ID, credential=CREDENTIAL) as client:
           while True:
               try:
                   async for change in client.events(transport="sse", on_snapshot=show_snapshot):
                       print("Changed items:", len(change["items"]))
                       read = await client.trip_read({"select": {"kind": "snapshot"}})
                       assert read["kind"] == "snapshot"
                       show_snapshot(read)
               except TransportError:
                   await asyncio.sleep(1)


   # To use a native WebSocket, change transport to "websocket".
   asyncio.run(watch())
   ```

## Use the client safely

- **Protect credentials and URLs.** Use a trusted HTTPS origin (HTTP is allowed only for `localhost`, `127.0.0.1`, or `::1`). Never log credentials, trip IDs, headers, or full trip URLs.
- **Pass a raw credential or a function that returns one.** Use an API key or an OAuth access token without the `Bearer ` prefix. Never pass a refresh token. Your application gets, stores, and refreshes tokens. Omit `credential` only if the server does not require sign-in.
- **Do not use a local cache as the source of truth.** Read the records you need after a `trip.changed` notice. After a disconnect, start a new stream with `on_snapshot`.
- **Retry writes yourself.** The client does not retry a write. For `trip_create` without sign-in, generate a random UUID v4 or a random base64url `idempotencyKey` of 32 to 128 characters. For signed-in calls and records in a trip, use 16 to 128 characters. Use a new key for each creation. Reuse it only when you retry the same input.
- **Run SDK wire tests after installing:**

  ```sh
  python -m unittest discover -s sdk/python/tests
  ```

---

## Reference

### Package and API version

- **Package:** `pacenotes-sdk` `1.0.0` (source-only, `requires-python = ">=3.11"`).
- **API version and paths:** Targets JSON-RPC 2.0 / PaceNotes API v1 (`app/openrpc.json`). Fixed paths appended to `base_url`: `/api/v1/rpc`, `/api/v1/events`, and `/api/v1/ws`.
- **Redirects:** Disabled on both HTTP (`follow_redirects=False`) and WebSocket handshakes.

### Authentication modes and headers

| Server mode | `credential=` | `trip_id` | `Authorization` header | `X-PaceNotes-Trip-Id` |
| --- | --- | --- | --- | --- |
| Sign-in enabled | Raw token or sync/async callable | Provided | `Bearer <token>` | `<trip_id>` |
| Sign-in enabled | Raw token or sync/async callable | `None` (bootstrap) | `Bearer <token>` | Omitted |
| Sign-in disabled | `None` | Provided | `Bearer <trip_id>` | Omitted |
| Sign-in disabled | `None` | `None` (bootstrap) | Omitted | Omitted |

- **Callable lifecycle:** When `credential` is a sync or async zero-argument callable, the SDK calls it afresh for every RPC, SSE connection, WebSocket call, and event stream (including new connections after disconnect). A failed callback aborts the call and does not fall back to trip-link access.

### Methods and transports

All methods in [openrpc.json](../../app/openrpc.json) have typed async wrappers accepting `TypedDict` parameters from `pacenotes.types`, plus generic `call(method, params, *, transport="http")`:

- **Bootstrap:** `trip_create`, `place_search`
- **Gohan:** `gohan_search`, `gohan_near_item`, `gohan_get`, `gohan_add`, `gohan_set_wanted`. Requires a connected Gohan account. Only `gohan_near_item` needs `trip_id`.
- **Trip:** `trip_read`, `trip_update`, `trip_set_dates`, `trip_change_currency`
- **Alternatives:** `alternatives_update`
- **Items:** `item_create`, `item_update`, `item_move`, `item_reorder`, `item_remove`
- **Tripmates:** `tripmate_create`, `tripmate_update`, `tripmate_remove`
- **Expenses:** `expense_create`, `expense_update`, `expense_remove`
- **Payments:** `payment_create`, `payment_update`, `payment_remove`

- **Call transports:** Every method accepts `transport="http"` (default) or `transport="websocket"`. Each WebSocket RPC call opens its own connection.
- **Client-side validation:** Create methods reject missing or invalid `idempotencyKey` values (must match `[A-Za-z0-9_-]{16,128}`) with `ValueError` before sending.

### Alternatives

Read `alternatives` to get all choices, option notes, schedule placements, and canonical items. Use this result's `version` for `alternatives_update`, not a trip or item version. The update returns a new `AlternativesRead`.

```python
routes = await client.trip_read({"select": {"kind": "alternatives"}})
assert routes["kind"] == "alternatives"
for choice in routes["choices"]:
    if choice["parentOptionId"] is not None:
        continue
    other = next((o for o in choice["options"] if o["id"] != choice["selectedId"]), None)
    if other is not None:
        displayed = {choice["id"]: other["id"]}
        route = await client.trip_read({"select": {"kind": "snapshot"}, "displayed": displayed})
        assert route["kind"] == "snapshot"
        print("Items on this route:", len(route["snapshot"]["order"]))
        # Only this write changes the selection for everyone.
        saved = await client.alternatives_update({
            "expected": routes["version"],
            "change": {"kind": "select", "optionId": other["id"]},
        })
        break
```

Without `displayed`, reads use the trip's selected route. Include parent choices in `displayed` for a nested option. Pass the same map and that snapshot's versions to item methods. `item_create` accepts `optionId` to put a new item in one option. `item_remove` deletes everywhere; `alternatives_update` with `kind: "remove"` removes a single placement. `expense_create` and `expense_update` accept `displayed` for expenses linked to a scheduled item.

### Reconnect and event stream rules

- `client.events(transport="sse" | "websocket")` yields `TripChange` flags and changed record IDs, not full records. When `change["alternatives"]` is true, refetch the choices and any affected route even if no item IDs changed. The flag defaults to `False` for notices from earlier servers.
- Set `on_snapshot` to a sync or async function that accepts a `SnapshotRead`. The SDK waits for the function to finish before it delivers buffered notices. Without `on_snapshot`, the SDK sends only notices.
- **SSE:** The client waits for the server to accept the subscription, then requests a snapshot over HTTP.
- **WebSocket:** The handshake does not confirm that the subscription is ready. The SDK requests the snapshot on the same socket, where the server waits for the subscription before it processes the call.
- Streams do not reconnect or replay notices. On disconnect, the client raises `TransportError`. Start a new stream with `on_snapshot`. Do not request a snapshot before you subscribe.

### Errors

- **`PaceNotesError`:** Raised for server JSON-RPC errors. Exposes `code`, `name`, `message`, and `data`.
- **`ConflictError(PaceNotesError)`:** Raised for `-32009` (`CONFLICT`). Exposes `.current` and `.version`.
- **`TransportError`:** Raised on network failure, stream disconnect, refused HTTP redirect, HTTP error without JSON-RPC payload, or invalid JSON-RPC data.
- **`ValueError` / `RuntimeError`:** Raised for invalid configuration, missing `trip_id` on trip methods, invalid `idempotencyKey`, invalid `transport`, or calls on a closed client.

See [External API and MCP](../../docs/external-api.md) for full protocol, versioning, and error rules.
