# Rust SDK

This source-only crate speaks PaceNotes JSON-RPC v1. Its two async clients share the same wire types and credential options. They do not retry writes or keep a local trip snapshot. Enable external access on the server and use a trusted HTTPS origin (HTTP is allowed for `localhost`, `127.0.0.1` or `[::1]`). Never log credentials, trip IDs or full trip URLs.

Add one backend to your Cargo dependencies:

```toml
pacenotes = { path = "../sdk/rust", default-features = false, features = ["reqwest"] }
```

Use `features = ["cyper"]` for the Cyper and Compio client instead. Add `compio-runtime = "0.12.6"` to the application for that client. The `cyper` feature selects Compio's polling driver, which works without Linux io_uring access. The application owns the runtime.

## Credentials

On a server with sign-in configured, pass a raw API key or OAuth access token with `.with_credential(token)?`. Do not include `Bearer ` or pass a refresh token. The SDK sends `Authorization: Bearer <credential>` for HTTP, SSE and the native WebSocket handshake. Set the client's trip ID to select a known trip with `X-PaceNotes-Trip-Id`; set it to `None` for `trip.create` and `place.search`. Neither secrets nor trip IDs are sent in request URLs, and neither backend follows redirects.

If your application manages OAuth, use `.with_credential_provider(current_token)?` instead. The callback takes no arguments and returns a future yielding `Result<String, pacenotes::Error>`. A sync token store can return `std::future::ready(result)`. The callback runs for each HTTP request and new SSE or WebSocket connection, including reconnects; a provider error aborts the request. The SDK does not acquire, refresh or persist tokens. The Tokio callback must be `Send + Sync` and its future `Send`; Compio supports local callbacks and futures.

The environment variables below are read by the examples, not by the SDK. For a legacy server without sign-in, omit `.with_credential(...)` and the provider. Bootstrap then has no authorization header. A trip client sends only `Authorization: Bearer <tripId>`, as before.

## Tokio and reqwest

```rust
use pacenotes::{ReadResult, ReadSelector, ReqwestClient, TripReadParams};

async fn read_trip() -> Result<(), Box<dyn std::error::Error>> {
    let base = std::env::var("PACENOTES_URL")?;
    let trip_id = std::env::var("PACENOTES_TRIP_ID")?;
    let client = ReqwestClient::new(&base, Some(trip_id))?
        .with_credential(std::env::var("PACENOTES_CREDENTIAL")?)?;
    let read = client.trip_read(TripReadParams { select: ReadSelector::Snapshot }).await?;
    if let ReadResult::Snapshot { snapshot, .. } = read {
        println!("Trip has {} days", snapshot.days.len());
    }
    Ok(())
}
```

A native WebSocket can call the same typed methods with `socket.call::<TripRead>(params).await?`. Use `socket.next_notice().await?` for changed IDs. `client.subscribe(callback).await` reads SSE notices. A stream has no replay. After a disconnect, read a new snapshot before listening again. A create needs a new idempotency key from the caller; only reuse the same key for an exact retry.

## Compio and Cyper

```rust
use pacenotes::{CyperClient, ReadSelector, TripReadParams};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let base = std::env::var("PACENOTES_URL")?;
    let trip_id = std::env::var("PACENOTES_TRIP_ID")?;
    compio_runtime::Runtime::new()?.block_on(async {
        let client = CyperClient::new(&base, Some(trip_id))?
            .with_credential(std::env::var("PACENOTES_CREDENTIAL")?)?;
        let read = client.trip_read(TripReadParams { select: ReadSelector::Snapshot }).await?;
        println!("Snapshot received: {}", matches!(read, pacenotes::ReadResult::Snapshot { .. }));
        Ok(())
    })
}
```

The Cyper client also has `subscribe`, `websocket`, `socket.call::<Method>`, and `socket.next_notice`. Select only one backend feature for a small dependency graph. Use a client with `None` as its trip ID for `trip.create` or `place.search`.

Run the isolated backend checks:

```sh
cargo test --manifest-path sdk/rust/Cargo.toml --no-default-features --features reqwest
cargo test --manifest-path sdk/rust/Cargo.toml --no-default-features --features cyper
```

Read [external API and MCP](../../docs/external-api.md) for versions, errors, and security rules. The source OpenRPC contract is `app/openrpc.json`.
