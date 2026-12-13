# TypeScript SDK

Import `createPaceNotesClient` from `app/src/sdk/index.ts`. The SDK talks to the fixed `/api/v1/` paths at `baseUrl`'s origin. Enable external access on the PaceNotes server first.

On a server with sign-in configured, pass a raw API key or OAuth access token as `credential`. The SDK sends `Authorization: Bearer <credential>` for **every** call, including `trip.create` and `place.search`. For a known trip, pass its `tripId` separately; the SDK sends `X-PaceNotes-Trip-Id` without including the ID in the request URL. For bootstrap, omit `tripId`.

```ts
import { createPaceNotesClient } from "./index";

export function search(baseUrl: string, apiKey: string, query: string) {
  return createPaceNotesClient({ baseUrl, credential: apiKey }).place.search({ query });
}

export function tripClient(baseUrl: string, tripId: string, currentToken: () => Promise<string>) {
  return createPaceNotesClient({ baseUrl, tripId, credential: currentToken });
}
```

A credential function may return a string or a promise. The SDK asks for the current token before each HTTP request, SSE connection, WebSocket handshake and reconnect, including snapshot refetches. Your application obtains, refreshes and stores the token; do not pass a refresh token or include the `Bearer ` prefix. A failed callback does not fall back to trip-link access. Writes are not automatically replayed.

Browser clients use `client.trip.read({ select: { kind: "snapshot" } })` and `client.subscribeChanges({ onRefetch, onChange, onDisconnect })` (fetch-based SSE). Use a short-lived token held by the application, not a long-lived API key embedded in browser code. Browser `EventSource` and `WebSocket` cannot supply the required headers; do not put secrets in query strings or subprotocols. In Node, import `subscribeNodeWebSocket` from `./node` and pass the client and the same callbacks. Both subscriptions refetch the snapshot after connecting, reconnect on disconnect and stop when you call `close()`.

Use a trusted HTTPS origin (HTTP is allowed for `localhost`, `127.0.0.1` or `[::1]`). The SDK does not follow redirects. If you supply `fetch`, it must be trusted and honor the request's redirect policy. Do not log credentials, trip IDs or headers.

For a server **without** sign-in configured, omit `credential`. Bootstrap requests then have neither header, and selecting a trip sends only the original `Authorization: Bearer <tripId>`.
