import { once } from "node:events";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { expect, it, onTestFinished } from "vitest";
import { WebSocketServer } from "ws";
import { createPaceNotesClient, subscribeNodeWebSocket } from "./node";

const tripId = "known-trip-0123456789";

async function listen(server: Server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Expected a TCP listener");
  return `http://127.0.0.1:${address.port}`;
}

async function stop(server: Server) {
  const closed = once(server, "close");
  server.close();
  server.closeAllConnections();
  await closed;
}

it.each([
  { options: {}, bearer: null, trip: null },
  { options: { tripId }, bearer: `Bearer ${tripId}`, trip: null },
  { options: { credential: "api-key" }, bearer: "Bearer api-key", trip: null },
  { options: { credential: "api-key", tripId }, bearer: "Bearer api-key", trip: tripId },
])("sends the correct bootstrap and trip headers: $options", async ({ options, bearer, trip }) => {
  const client = createPaceNotesClient({
    ...options,
    baseUrl: "https://planner.example/",
    fetch: async (input, init) => {
      const request = new Request(input, init);
      expect(request.url).toBe("https://planner.example/api/v1/rpc");
      expect(request.headers.get("authorization")).toBe(bearer);
      expect(request.headers.get("x-pacenotes-trip-id")).toBe(trip);
      const { id } = await request.json();
      return Response.json({ jsonrpc: "2.0", id, result: { places: [] } });
    },
  });
  await expect(client.place.search({ query: "Kyoto" })).resolves.toEqual({ places: [] });
});

it("does not fall back to a trip bearer when a token provider has no current token", async () => {
  const client = createPaceNotesClient({
    baseUrl: "https://planner.example/",
    tripId,
    credential: async () => "",
    fetch: async () => {
      throw new Error("Unexpected request");
    },
  });
  await expect(client.trip.read({ select: { kind: "snapshot" } })).rejects.toThrow(
    "Invalid credential",
  );
});

it.each(["sse", "websocket"] as const)(
  "gets the current token for each %s connection and snapshot, including reconnect",
  async (transport) => {
    const seen: unknown[] = [];
    const record = (request: IncomingMessage) => {
      seen.push([
        request.url,
        request.headers.authorization,
        request.headers["x-pacenotes-trip-id"],
      ]);
    };
    let disconnect: (() => void) | undefined;
    const server = createServer(async (request, response) => {
      record(request);
      if (request.url === "/api/v1/events") {
        response.writeHead(200, { "Content-Type": "text/event-stream" });
        response.flushHeaders();
        disconnect = () => response.end();
        return;
      }
      let body = "";
      for await (const chunk of request) body += chunk;
      response.end(
        JSON.stringify({ jsonrpc: "2.0", id: JSON.parse(body).id, result: { kind: "snapshot" } }),
      );
    });
    const sockets = new WebSocketServer({ server, path: "/api/v1/ws" });
    sockets.on("connection", (socket, request) => {
      record(request);
      disconnect = () => socket.close();
    });
    const baseUrl = await listen(server);
    let generation = 0;
    const client = createPaceNotesClient({
      baseUrl,
      tripId,
      credential: async () => `token-${++generation}`,
    });
    const reconnected = Promise.withResolvers<void>();
    let reconnecting = false;
    const callbacks = {
      onChange() {},
      onDisconnect(error: Error) {
        if (!reconnecting) reconnected.reject(error);
      },
      onRefetch() {
        if (reconnecting) reconnected.resolve();
        else {
          reconnecting = true;
          disconnect?.();
        }
      },
    };
    const subscription =
      transport === "sse"
        ? client.subscribeChanges(callbacks)
        : subscribeNodeWebSocket(client, callbacks);
    onTestFinished(async () => {
      subscription.close();
      for (const socket of sockets.clients) socket.terminate();
      sockets.close();
      await stop(server);
    });
    await reconnected.promise;
    const path = transport === "sse" ? "/api/v1/events" : "/api/v1/ws";
    expect(seen).toEqual([
      [path, "Bearer token-1", tripId],
      ["/api/v1/rpc", "Bearer token-2", tripId],
      [path, "Bearer token-3", tripId],
      ["/api/v1/rpc", "Bearer token-4", tripId],
    ]);
  },
);

it.each(["rpc", "sse", "websocket"] as const)(
  "does not follow a %s redirect to another origin",
  async (transport) => {
    let redirected = false;
    let forwarded = false;
    const other = createServer((_request, response) => {
      forwarded = true;
      response.end();
    });
    other.on("upgrade", (_request, socket) => {
      forwarded = true;
      socket.destroy();
    });
    const location = await listen(other);
    const server = createServer((_request, response) => {
      redirected = true;
      response.writeHead(307, { location }).end();
    });
    server.on("upgrade", (_request, socket) => {
      redirected = true;
      socket.end(
        `HTTP/1.1 307 Temporary Redirect\r\nLocation: ${location.replace("http:", "ws:")}\r\nContent-Length: 0\r\n\r\n`,
      );
    });
    const baseUrl = await listen(server);
    onTestFinished(async () => {
      await Promise.all([stop(server), stop(other)]);
    });
    const client = createPaceNotesClient({ baseUrl, tripId, credential: "api-key" });
    if (transport === "rpc") {
      await expect(client.trip.read({ select: { kind: "snapshot" } })).rejects.toThrow();
    } else {
      const disconnected = Promise.withResolvers<void>();
      const callbacks = {
        onRefetch() {
          disconnected.reject(new Error("Unexpected subscription"));
        },
        onChange() {},
        onDisconnect() {
          disconnected.resolve();
        },
      };
      const subscription =
        transport === "sse"
          ? client.subscribeChanges(callbacks)
          : subscribeNodeWebSocket(client, callbacks);
      // Stop the automatic reconnect after observing the refused redirect.
      try {
        await disconnected.promise;
      } finally {
        subscription.close();
      }
    }
    expect(redirected).toBe(true);
    expect(forwarded).toBe(false);
  },
);
