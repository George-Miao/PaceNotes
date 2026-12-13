# PaceNotes Python SDK

Install from this source tree with `python -m pip install ./sdk/python`. This package is not published to a registry. Python 3.11 or later is required. Set `PACENOTES_EXTERNAL_ENABLED=true` on the server. Use a trusted HTTPS origin (HTTP is allowed for `localhost`, `127.0.0.1` or `[::1]`). Do not log credentials, trip IDs, headers or full trip URLs.

On a server with sign-in configured, pass `credential=` with a raw API key or OAuth access token, not a refresh token or a string prefixed with `Bearer `. The SDK sends `Authorization: Bearer <credential>` on every HTTP request and WebSocket upgrade. A known trip is selected separately with `X-PaceNotes-Trip-Id`. The SDK does not follow redirects.

Instead of a fixed string, pass your application's sync or async zero-argument function, e.g. `PaceNotesClient(BASE_URL, TRIP_ID, credential=token_store.current_token)`. The SDK calls it afresh for every RPC, SSE connection, WebSocket call or event subscription, including new connections after disconnect. The application owns token acquisition, storage and refresh; a failed callback does not fall back to trip-link access.

In the examples below `PACENOTES_CREDENTIAL` is an application environment variable, not an SDK default. Omit it only for a server without sign-in: bootstrap then has no bearer, and a trip request sends the original `Authorization: Bearer <tripId>` with no selection header.

```python
import asyncio
import os
import secrets

from pacenotes import ConflictError, PaceNotesClient, TransportError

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
        finance = await client.trip_read(
            {"select": {"kind": "finance"}}, transport="websocket"
        )
        assert finance["kind"] == "finance"


asyncio.run(main())
```

Bootstrap methods need the credential on an authenticated server, but no trip ID:

```python
async with PaceNotesClient(BASE_URL, credential=CREDENTIAL) as client:
    places = await client.place_search({"query": "Kyoto"})
    result = await client.trip_create({
        "idempotencyKey": secrets.token_urlsafe(24),
        "startDate": "2026-11-01",
        "endDate": "2026-11-03",
        "destination": {"placeId": places["places"][0]["placeId"]},
    })
    # Store result["id"] securely and select it on a trip client.
```

Use `transport="sse"` or `transport="websocket"` for live changed-ID notices. A notice has only changed record IDs, not full records. A stream has no replay. If the stream disconnects, fetch a new snapshot before you subscribe again. Do not keep a local trip cache as an authority.

```python
async def watch() -> None:
    async with PaceNotesClient(BASE_URL, TRIP_ID, credential=CREDENTIAL) as client:
        while True:
            await client.trip_read({"select": {"kind": "snapshot"}})
            try:
                async for change in client.events(transport="sse"):
                    print(change["items"])  # IDs; refetch the records you need.
                    await client.trip_read({"select": {"kind": "snapshot"}})
            except TransportError:
                await asyncio.sleep(1)
                # The next iteration refetches before opening a new stream.

# To use native WebSocket notices instead, call client.events(transport="websocket").
```

Each typed method takes a `TypedDict` from `pacenotes.types` and accepts `transport="http"` or `transport="websocket"`. All 20 methods in `app/openrpc.json` have named wrappers. `call(method, params, transport=...)` is also available for generic callers. Create methods reject absent or invalid idempotency keys before sending. The client does not retry writes or cache trip data. Server JSON-RPC errors raise `PaceNotesError`, with `code`, `name`, `message`, and `data`; `ConflictError.current` and `.version` expose the conflict payload.

Run the SDK wire tests after installing the package: `python -m unittest discover -s sdk/python/tests`.
