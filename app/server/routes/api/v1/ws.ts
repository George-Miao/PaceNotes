import { defineHandler, defineWebSocketHandler } from "nitro";
import { externalAccess, selectedTrip } from "../../../../src/features/external/access.server";
import { ExternalError, tripChangeSchema } from "../../../../src/features/external/contract";
import { subscribeTripChanges } from "../../../../src/features/external/events.server";
import {
  allowedWebSocketOrigin,
  baseUrl,
  externalEnabled,
  externalRpcError,
  handleRpcText,
  invalidRpcRequest,
  maxRpcBytes,
} from "./transport";

type Connection = {
  tripId: string | null;
  closed: boolean;
  ready: Promise<void>;
  unsubscribe: (() => Promise<void>) | null;
  unwatch?: () => void;
};

const connections = new Map<string, Connection>();

const wsHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

function wsRejection(body: string, status: number): Response {
  return new Response(body, { status, headers: wsHeaders });
}

async function releaseConnection(id: string): Promise<void> {
  const connection = connections.get(id);
  if (!connection) return;
  connections.delete(id);
  connection.closed = true;
  connection.unwatch?.();
  const unsubscribe = connection.unsubscribe;
  connection.unsubscribe = null;
  if (unsubscribe) await unsubscribe().catch(() => {});
}

function closePeer(
  peer: { id: string; close(code: number, reason: string): void },
  code: number,
  reason: string,
): void {
  void releaseConnection(peer.id);
  try {
    peer.close(code, reason);
  } catch {
    // The socket may have closed already.
  }
}

const handler = defineWebSocketHandler({
  async upgrade(request) {
    if (!externalEnabled()) return wsRejection("Not Found", 404);
    if (!allowedWebSocketOrigin(request)) return wsRejection("Forbidden", 403);
    if (new URL(request.url).search) return wsRejection("Query parameters are not accepted", 400);
    try {
      const access = await externalAccess(request.headers, wsHeaders);
      if (access instanceof Response) return access;
      selectedTrip(request.headers, access);
    } catch {
      return wsRejection("Forbidden", 403);
    }
    return { headers: wsHeaders };
  },
  async open(peer) {
    const ready = Promise.withResolvers<void>();
    const connection: Connection = {
      tripId: null,
      closed: false,
      unsubscribe: null,
      ready: ready.promise,
    };
    connections.set(peer.id, connection);
    try {
      const access = await externalAccess(peer.request.headers);
      if (connection.closed) return;
      if (access instanceof Response) return closePeer(peer, 1008, "Unauthorized");
      const tripId = selectedTrip(peer.request.headers, access);
      connection.tripId = tripId;
      if (access) {
        connection.unwatch = await access.watch(() => closePeer(peer, 1008, "Unauthorized"));
        if (connection.closed) return connection.unwatch();
      }
      if (tripId === null) return;
      const unsubscribe = await subscribeTripChanges(tripId, (change) => {
        if (connection.closed) return;
        const parsed = tripChangeSchema.safeParse(change);
        if (!parsed.success) {
          closePeer(peer, 1011, "Invalid change");
          return;
        }
        if (peer.bufferedAmount > maxRpcBytes) {
          closePeer(peer, 1013, "Slow client");
          return;
        }
        try {
          peer.send(
            JSON.stringify({ jsonrpc: "2.0", method: "trip.changed", params: parsed.data }),
          );
        } catch {
          closePeer(peer, 1011, "WebSocket error");
        }
      });
      if (connection.closed) await unsubscribe();
      else connection.unsubscribe = unsubscribe;
    } catch (error) {
      if (connection.closed) return;
      try {
        peer.send(JSON.stringify(externalRpcError(null, error)));
      } catch {
        // The error response is unavailable after the socket closes.
      }
      closePeer(peer, error instanceof ExternalError ? 1008 : 1011, "Trip unavailable");
    } finally {
      ready.resolve();
    }
  },
  async message(peer, message) {
    const connection = connections.get(peer.id);
    if (!connection || connection.closed) return;
    await connection.ready;
    if (connection.closed) return;
    const access = await externalAccess(peer.request.headers);
    if (access instanceof Response) {
      return closePeer(peer, 1008, "Unauthorized");
    }
    let text: string;
    try {
      const bytes = message.uint8Array();
      if (bytes.byteLength > maxRpcBytes) {
        try {
          peer.send(JSON.stringify(invalidRpcRequest("Request is too large")));
        } catch {
          // The socket cannot receive an error response after it closes.
        }
        closePeer(peer, 1009, "Request is too large");
        return;
      }
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      text = "";
    }
    const response = await handleRpcText(text, {
      tripId: connection.tripId,
      credentialId: access?.id ?? null,
      clientAddress: peer.remoteAddress ?? "unknown",
      baseUrl: access?.origin ?? baseUrl(peer.request),
    });
    if (connection.closed) return;
    if (peer.bufferedAmount > maxRpcBytes) {
      closePeer(peer, 1013, "Slow client");
      return;
    }
    try {
      peer.send(JSON.stringify(response));
    } catch {
      closePeer(peer, 1011, "WebSocket error");
    }
  },
  async close(peer) {
    await releaseConnection(peer.id);
  },
  error(peer) {
    closePeer(peer, 1011, "WebSocket error");
  },
});

export default defineHandler((event) => {
  if (!externalEnabled()) return wsRejection("Not Found", 404);
  return handler(event);
});
