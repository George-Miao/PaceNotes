import { once } from "node:events";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { expect, it, onTestFinished } from "vitest";
import { WebSocketServer } from "ws";
import { versions } from "../features/external/state.server";
import { createInitialSnapshot } from "../features/trip/model";
import type { ChangeCallbacks } from "./index";
import { createPaceNotesClient, subscribeNodeWebSocket } from "./node";

const tripId = "known-trip-0123456789";
const snapshot = createInitialSnapshot(tripId, {
  startDate: "2027-01-01",
  endDate: "2027-01-02",
  destination: { placeId: "destination" },
  timeZone: "UTC",
});
const result = { kind: "snapshot", snapshot, versions: versions(snapshot) };
const change = { trip: true, order: false, items: [], tripmates: [], expenses: [], payments: [] };
const routeChange = { ...change, trip: false, alternatives: true };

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

it("allows personal Gohan search without a trip but requires one for stop proximity", async () => {
  const client = createPaceNotesClient({
    baseUrl: "https://planner.example",
    credential: "personal-key",
    fetch: async (input, init) => {
      const request = new Request(input, init);
      expect(request.headers.get("authorization")).toBe("Bearer personal-key");
      expect(request.headers.has("x-pacenotes-trip-id")).toBe(false);
      const { id } = await request.json();
      return Response.json({ jsonrpc: "2.0", id, result: { places: [], nextCursor: null } });
    },
  });
  await expect(client.gohan.search({ wanted: true })).resolves.toEqual({
    places: [],
    nextCursor: null,
  });
  await expect(client.gohan.nearItem({ itemId: "lunch" })).rejects.toThrow("A trip ID is required");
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

it.each([
  { kind: "snapshot", snapshot, versions: { ...result.versions, trip: "invalid" } },
  { kind: "items", records: [], nextCursor: null },
])("rejects an invalid or mismatched $kind result for a snapshot read", async (invalid) => {
  const client = createPaceNotesClient({
    baseUrl: "https://planner.example/",
    tripId,
    fetch: async (input, init) => {
      const { id } = await new Request(input, init).json();
      return Response.json({ jsonrpc: "2.0", id, result: invalid });
    },
  });
  await expect(client.trip.read({ select: { kind: "snapshot" } })).rejects.toThrow(
    "Invalid JSON-RPC result",
  );
});

it("accepts tagged alternatives writes but rejects that same payload for a displayed snapshot", async () => {
  const choice = {
    id: "rail",
    name: "Train",
    dayId: "2027-01-01",
    parentOptionId: null,
    selectedId: "early",
    options: [
      { id: "early", name: "Early", note: "", placements: [] },
      { id: "late", name: "Late", note: "Lunch first", placements: [] },
    ],
  };
  const alternatives = {
    kind: "alternatives",
    choices: [choice],
    items: {},
    order: [],
    version: "a".repeat(64),
  };
  const client = createPaceNotesClient({
    baseUrl: "https://planner.example/",
    tripId,
    fetch: async (input, init) => {
      const { id, method, params } = await new Request(input, init).json();
      const updated = method === "alternatives.update";
      if (updated) {
        expect(params.expected).toBe(alternatives.version);
      } else if (params.select.kind === "snapshot") {
        expect(params.displayed).toEqual({ rail: "late" });
      }
      return Response.json({
        jsonrpc: "2.0",
        id,
        result: updated
          ? {
              ...alternatives,
              choices: [{ ...choice, selectedId: "late" }],
              version: "b".repeat(64),
            }
          : alternatives,
      });
    },
  });
  const read = await client.trip.read({ select: { kind: "alternatives" } });
  const saved = await client.alternatives.update({
    expected: read.version,
    change: { kind: "select", optionId: "late" },
  });
  expect(saved.choices[0]?.selectedId).toBe("late");
  expect(saved.version).toBe("b".repeat(64));
  await expect(
    client.trip.read({ select: { kind: "snapshot" }, displayed: { rail: "late" } }),
  ).rejects.toThrow("Invalid JSON-RPC result");
});

it.each(["sse", "websocket"] as const)(
  "subscribes before the snapshot, queues notices, and refreshes the token on %s reconnect",
  async (transport) => {
    const seen: unknown[] = [];
    const reads: unknown[] = [];
    const delivered: unknown[] = [];
    const notices = [change, routeChange];
    const answer = (body: string) => {
      const { id, method, params } = JSON.parse(body);
      reads.push({ method, params });
      return JSON.stringify({ jsonrpc: "2.0", id, result });
    };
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
        response.write(`event: trip.changed\ndata: ${JSON.stringify(notices[reads.length])}\n\n`);
        disconnect = () => response.end();
        return;
      }
      let body = "";
      for await (const chunk of request) body += chunk;
      response.end(answer(body));
    });
    const sockets = new WebSocketServer({ server, path: "/api/v1/ws" });
    sockets.on("connection", (socket, request) => {
      record(request);
      socket.on("message", (data) => {
        socket.send(
          JSON.stringify({ jsonrpc: "2.0", method: "trip.changed", params: notices[reads.length] }),
        );
        socket.send(answer(data.toString()));
      });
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
    const callbacks: ChangeCallbacks = {
      onChange(notice) {
        delivered.push(notice);
        if (reconnecting) reconnected.resolve();
        else disconnect?.();
      },
      onDisconnect(error) {
        if (reconnecting || !delivered.length) reconnected.reject(error);
        reconnecting = true;
      },
      onRefetch(snapshot) {
        delivered.push(snapshot);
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
    const read = { method: "trip.read", params: { select: { kind: "snapshot" } } };
    expect(reads).toEqual([read, read]);
    expect(delivered).toEqual([result, { ...change, alternatives: false }, result, routeChange]);
    const paths =
      transport === "sse"
        ? ["/api/v1/events", "/api/v1/rpc", "/api/v1/events", "/api/v1/rpc"]
        : ["/api/v1/ws", "/api/v1/ws"];
    expect(seen).toEqual(paths.map((path, i) => [path, `Bearer token-${i + 1}`, tripId]));
  },
);

it("validates each WebSocket result against its pending call, even out of order", async () => {
  const server = createServer();
  const sockets = new WebSocketServer({ server });
  sockets.on("connection", (socket) => {
    let removeId: number | undefined;
    socket.on("message", (data) => {
      const { id, method } = JSON.parse(data.toString());
      if (method === "item.remove") {
        removeId = id;
        return;
      }
      socket.send(JSON.stringify({ jsonrpc: "2.0", id, result }));
      if (removeId !== undefined)
        socket.send(JSON.stringify({ jsonrpc: "2.0", id: removeId, result: { removed: true } }));
    });
  });
  const client = createPaceNotesClient({ baseUrl: await listen(server), tripId });
  const ready = Promise.withResolvers<void>();
  const subscription = subscribeNodeWebSocket(client, {
    onChange() {},
    onRefetch: () => ready.resolve(),
    onDisconnect: ready.reject,
  });
  onTestFinished(async () => {
    subscription.close();
    for (const socket of sockets.clients) socket.terminate();
    sockets.close();
    await stop(server);
  });
  await ready.promise;
  const remove = subscription.call("item.remove", { id: "item", expected: "0".repeat(64) });
  const read = subscription.call("trip.read", { select: { kind: "snapshot" } });
  await Promise.all([
    expect(remove).rejects.toThrow("Invalid JSON-RPC result"),
    expect(read).resolves.toEqual(result),
  ]);
});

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
