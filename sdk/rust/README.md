# Rust SDK

Use the `pacenotes` crate from source to call PaceNotes JSON-RPC v1. Choose `ReqwestClient` for Tokio or `CyperClient` for Compio. Both use the same wire types, credential options, and method names.

## Make your first call

1. **Add one backend feature to `Cargo.toml`.** Enable `PACENOTES_EXTERNAL_ENABLED=true` on the PaceNotes server first.

   For Tokio (`reqwest`):

   ```toml
   pacenotes = { path = "../sdk/rust", default-features = false, features = ["reqwest"] }
   tokio = { version = "1", features = ["net", "rt"] }
   ```

   For Compio (`cyper`), enable `features = ["cyper"]` instead and add `compio-runtime = "0.12.6"` to your application. Select only one backend feature to keep the dependency graph small.

2. **Read a trip snapshot.** The environment variables below are read by the examples, not by the SDK.

   With Tokio and `reqwest`:

   ```rust
   use pacenotes::{ReadResult, ReadSelector, ReqwestClient, TripReadParams};

   fn main() -> Result<(), Box<dyn std::error::Error>> {
       tokio::runtime::Builder::new_current_thread()
           .enable_all()
           .build()?
           .block_on(read_trip())
   }

   async fn read_trip() -> Result<(), Box<dyn std::error::Error>> {
       let base = std::env::var("PACENOTES_URL")?;
       let trip_id = std::env::var("PACENOTES_TRIP_ID")?;
       let mut client = ReqwestClient::new(&base, Some(trip_id))?;
       if let Ok(token) = std::env::var("PACENOTES_CREDENTIAL") {
           client = client.with_credential(token)?;
       }
       let read = client
           .trip_read(TripReadParams { select: ReadSelector::Snapshot })
           .await?;
       if let ReadResult::Snapshot { snapshot, .. } = read {
           println!("Trip has {} days", snapshot.days.len());
       }
       Ok(())
   }
   ```

   With Compio and `cyper`:

   ```rust
   use pacenotes::{CyperClient, ReadSelector, TripReadParams};

   fn main() -> Result<(), Box<dyn std::error::Error>> {
       let base = std::env::var("PACENOTES_URL")?;
       let trip_id = std::env::var("PACENOTES_TRIP_ID")?;
       compio_runtime::Runtime::new()?.block_on(async {
           let mut client = CyperClient::new(&base, Some(trip_id))?;
           if let Ok(token) = std::env::var("PACENOTES_CREDENTIAL") {
               client = client.with_credential(token)?;
           }
           let read = client
               .trip_read(TripReadParams { select: ReadSelector::Snapshot })
               .await?;
           println!(
               "Snapshot received: {}",
               matches!(read, pacenotes::ReadResult::Snapshot { .. })
           );
           Ok(())
       })
   }
   ```

3. **Bootstrap without a trip ID.** Construct a client with `None` as `trip_id` to call `trip_create` or `place_search`.
4. **Subscribe before you read the live snapshot.** There is no replay. Use one of these functions with the client above. For Compio, replace `ReqwestClient` with `CyperClient`.

   ```rust
   use pacenotes::{Error, ReadResult, ReadSelector, ReqwestClient, TripRead, TripReadParams};

   async fn watch_sse(client: &ReqwestClient) -> Result<(), Error> {
       client.subscribe_with_snapshot(
           |snapshot, _versions| println!("Trip has {} days", snapshot.days.len()),
           |change| println!("Changed items: {}", change.items.len()),
       ).await
   }

   async fn watch_socket(client: &ReqwestClient) -> Result<(), Error> {
       let mut socket = client.websocket().await?;
       let read = socket.call::<TripRead>(TripReadParams {
           select: ReadSelector::Snapshot,
       }).await?;
       let ReadResult::Snapshot { snapshot, .. } = read else {
           return Err(Error::Protocol("expected a trip snapshot"));
       };
       println!("Trip has {} days", snapshot.days.len());
       loop {
           let change = socket.next_notice().await?;
           println!("Changed items: {}", change.items.len());
       }
   }
   ```

   After each disconnect, call the watch function again. Use the notices to read the records that changed.

## Use the client safely

- **Protect secrets and origins.** Use a trusted HTTPS origin (HTTP is allowed only for `localhost`, `127.0.0.1`, or `[::1]`). Never log credentials, trip IDs, or full trip URLs.
- **Pass raw tokens or a credential provider.** Use `.with_credential(token)?` or `.with_credential_provider(provider)?` on servers with sign-in configured. Do not include a `Bearer ` prefix or pass a refresh token. A synchronous token store can return `std::future::ready(result)`. Omit both credential methods only for legacy servers without sign-in.
- **Protect retries.** For `trip_create` without sign-in, generate a random UUID v4 or a random base64url `idempotency_key` of 32 to 128 characters. For signed-in calls and records in a trip, use 16 to 128 characters. Use a new key for each creation. Reuse it only for an exact retry.
- **Handle write conflicts.** Neither client retries writes or stores a trip snapshot. If `Error::Rpc(err)` has `err.kind() == RpcCode::Conflict`, use `err.conflict::<T>()` to read the current record.
- **Run isolated backend tests:**

  ```sh
  cargo test --manifest-path sdk/rust/Cargo.toml --no-default-features --features reqwest
  cargo test --manifest-path sdk/rust/Cargo.toml --no-default-features --features cyper
  ```

---

## Reference

### Crate, features, and API version

- **Crate:** `pacenotes` `1.0.0` (source-only, Rust edition 2024, `default = []`).
- **Backends:**
  - `reqwest`: Tokio + `reqwest` (HTTP/SSE) + `tokio-tungstenite` (WebSocket).
  - `cyper`: Compio + `cyper` (HTTP/SSE) + `compio-ws` (WebSocket). Selects `compio-driver`'s `polling` driver so Linux `io_uring` access is not required; the application owns the Compio runtime.
- **API version and endpoints:** Targets JSON-RPC 2.0 / PaceNotes API v1 (`app/openrpc.json`). `base_url` must be an HTTP(S) origin with no path, credentials, query, or fragment. Fixed paths: `/api/v1/rpc`, `/api/v1/events`, and `/api/v1/ws`. Neither backend follows redirects, and neither sends secrets or trip IDs in request URLs.

### Authentication modes, headers, and provider bounds

| Server mode | Credential option | `trip_id` | `Authorization` header | `X-PaceNotes-Trip-Id` |
| --- | --- | --- | --- | --- |
| Sign-in enabled | `.with_credential` / `.with_credential_provider` | `Some(id)` | `Bearer <token>` | `<id>` |
| Sign-in enabled | `.with_credential` / `.with_credential_provider` | `None` (bootstrap) | `Bearer <token>` | Omitted |
| Sign-in disabled | Omitted | `Some(id)` | `Bearer <id>` | Omitted |
| Sign-in disabled | Omitted | `None` (bootstrap) | Omitted | Omitted |

- **Provider lifecycle:** The callback takes no arguments, returns a future yielding `Result<String, pacenotes::Error>`, and runs on every HTTP request and every new SSE or WebSocket connection (including reconnects). A provider error aborts the request without falling back. The SDK does not acquire, refresh, or persist tokens.
- **Trait bounds:** `ReqwestClient::with_credential_provider` requires `F: Fn() -> Fut + Send + Sync + 'static` and `Fut: Future<Output = Result<String, Error>> + Send + 'static`. `CyperClient::with_credential_provider` supports local `'static` callbacks and futures (`!Send`).

### Methods and transports

Both `ReqwestClient` and `CyperClient` expose all JSON-RPC v1 methods from [openrpc.json](../../app/openrpc.json) plus generic `client.call::<M>(params)`:

- **Bootstrap:** `trip_create`, `place_search`
- **Gohan:** `gohan_search`, `gohan_near_item`, `gohan_get`, `gohan_add`, `gohan_set_wanted`. Requires a connected Gohan account. Only `gohan_near_item` needs `trip_id`.
- **Trip:** `trip_read`, `trip_update`, `trip_set_dates`, `trip_change_currency`
- **Alternatives:** `alternatives_update`
- **Items:** `item_create`, `item_update`, `item_move`, `item_reorder`, `item_remove`
- **Tripmates:** `tripmate_create`, `tripmate_update`, `tripmate_remove`
- **Expenses:** `expense_create`, `expense_update`, `expense_remove`
- **Payments:** `payment_create`, `payment_update`, `payment_remove`

- **WebSocket multiplexing:** `socket.call::<M>(params)` allows a single in-flight request per socket; `trip.changed` notices arriving during a call are queued and returned by `socket.next_notice()`. Call `socket.close().await` to close the socket cleanly.
- **Cancellation:** If you cancel a WebSocket call in progress, the SDK drops the connection. Further calls and `next_notice()` return `Error::Disconnected`. Open a new socket. The server can still apply a write even if you did not receive the reply.

### Alternatives

Read `ReadSelector::Alternatives` to get every choice, option note, schedule placement, and canonical item. Use the returned `version` when changing the alternatives, not a trip or item version. `alternatives_update` returns a fresh `AlternativesRead`.

```rust
use pacenotes::{
    AlternativeChange, AlternativesUpdateParams, Error, OnRoute, OptionSelection, ReadResult,
    ReadSelector, ReqwestClient, TripReadParams,
};

async fn select_other_route(client: &ReqwestClient) -> Result<(), Error> {
    let read = client.trip_read(TripReadParams { select: ReadSelector::Alternatives }).await?;
    let ReadResult::Alternatives(routes) = read else {
        return Err(Error::Protocol("expected alternatives"));
    };
    let Some(choice) = routes.choices.iter().find(|c| c.parent_option_id.is_none()) else {
        return Ok(());
    };
    let Some(other) = choice.options.iter().find(|o| o.id != choice.selected_id) else {
        return Ok(());
    };
    // A displayed route does not change the shared selection.
    let displayed = OptionSelection::from([(choice.id.clone(), other.id.clone())]);
    let params = OnRoute::from(TripReadParams { select: ReadSelector::Snapshot }).displayed(displayed);
    let ReadResult::Snapshot { snapshot, .. } = client.trip_read(params).await? else {
        return Err(Error::Protocol("expected a snapshot"));
    };
    println!("Items on this route: {}", snapshot.order.len());
    // Only this write selects the route for everyone.
    client.alternatives_update(AlternativesUpdateParams {
        expected: routes.version,
        change: AlternativeChange::Select { option_id: other.id.clone() },
    }).await?;
    Ok(())
}
```

Normal calls use the trip's selected route. Wrap the original params in `OnRoute::from(params).displayed(selection)` to read or edit another route, including all parent choices for nested options. Use that snapshot's versions for item writes. For `item_create`, add `.in_option(option_id)` to scope a new item. `item_remove` deletes everywhere; use `AlternativeChange::Remove` to remove one placement. `expense_create` and `expense_update` also accept `OnRoute` for expenses linked to scheduled items. The same params work with `socket.call::<TripRead>` and the corresponding write methods.

When `change.alternatives` is true, refetch the choices and any affected route even if `change.items` is empty. Older notices without the flag decode as `false`.

### Reconnect and stream rules

- Neither transport reconnects or replays notices. On a disconnect, open a new subscription and get a new snapshot. Do not read the snapshot before you subscribe.
- **SSE:** `subscribe_with_snapshot` waits for the server to accept the subscription before it requests a snapshot. It delivers buffered notices after the snapshot callback returns. Use `subscribe` only if you need notices without a snapshot.
- **WebSocket:** The handshake does not confirm that the subscription is ready. Request the snapshot on the **same socket**. The server waits for the subscription before it processes the call. The SDK queues notices until you call `next_notice()`.

### Errors

- **`pacenotes::Error`:** `Configuration(&'static str)`, `Transport(&'static str)`, `HttpStatus(u16)`, `Protocol(&'static str)`, `Codec(serde_json::Error)`, `Rpc(RpcError)`, and `Disconnected`.
- **`RpcError`:** Exposes `code: i32`, `message: String`, `data: Option<serde_json::Value>`, `.kind() -> RpcCode`, and `.conflict::<T>() -> Result<Option<Conflict<T>>, serde_json::Error>` (`Conflict<T>` has `current: Option<T>` and `version: Option<String>`).
- **`RpcCode`:** `InvalidParams` (`-32602`), `Forbidden` (`-32003`), `NotFound` (`-32004`), `Conflict` (`-32009`), `RateLimit` (`-32029`), `ProviderUnavailable` (`-32052`), and `Other(i32)`.

Read [External API and MCP](../../docs/external-api.md) for versions, errors, and security rules. The source OpenRPC contract is [app/openrpc.json](../../app/openrpc.json).
