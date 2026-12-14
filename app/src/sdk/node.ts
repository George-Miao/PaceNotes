import type WebSocket from "ws";
import type { ExternalMethod, TripChange } from "../features/external/contract";
import {
  type ChangeCallbacks,
  type MethodParams,
  type MethodResult,
  type PaceNotesClient,
  parseRpcResponse,
  parseTripChange,
} from "./index";

export type {
  AlternativeChange,
  AlternativesRead,
  ChangeCallbacks,
  MethodParams,
  MethodResult,
  OptionSelection,
  PaceNotesClientOptions,
  Placement,
  TripChange,
  TripChoice,
  TripOption,
} from "./index";
export {
  createPaceNotesClient,
  PaceNotesClient,
  PaceNotesConflictError,
  PaceNotesRpcError,
} from "./index";

export interface NodeSocketSubscription {
  /** Calls are available after onRefetch. In-flight calls fail on disconnect; they are not retried. */
  call<M extends ExternalMethod>(method: M, params: MethodParams<M>): Promise<MethodResult<M>>;
  close(): void;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Node-only WebSocket transport. Import this module only on Node; browser clients use fetch and SSE. */
export function subscribeNodeWebSocket(
  client: PaceNotesClient,
  callbacks: ChangeCallbacks,
): NodeSocketSubscription {
  if (!client.tripId) throw new Error("A trip ID is required for WebSocket subscriptions");
  let closed = false;
  let ready = false;
  let socket: WebSocket | undefined;
  let timer: NodeJS.Timeout | undefined;
  let attempts = 0;
  let nextId = 0;
  const pending = new Map<number, PromiseWithResolvers<unknown>>();
  const notices: TripChange[] = [];

  async function send<M extends ExternalMethod>(
    connection: WebSocket,
    method: M,
    params: MethodParams<M>,
  ): Promise<MethodResult<M>> {
    const id = ++nextId;
    const request = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    const call = Promise.withResolvers<unknown>();
    pending.set(id, call);
    connection.send(request, (error) => {
      if (!error) return;
      pending.delete(id);
      call.reject(error);
    });
    return parseRpcResponse(await call.promise, id, method, params);
  }

  const disconnect = (error: Error, instance?: WebSocket) => {
    if (socket !== instance) return;
    socket = undefined;
    ready = false;
    notices.length = 0;
    for (const call of pending.values()) call.reject(error);
    pending.clear();
    if (closed) return;
    callbacks.onDisconnect(error);
    if (closed) return;
    timer = setTimeout(
      () => {
        void connect();
      },
      Math.min(30_000, 1_000 * 2 ** Math.min(attempts++, 5)),
    );
  };

  const connect = async () => {
    try {
      // ws supplies an authenticated Node Upgrade request; browser WebSocket cannot set headers.
      const { default: WebSocketClient } = await import("ws");
      if (closed) return;
      const headers = await client.authorization();
      if (closed) return;
      const url = client.url("/api/v1/ws");
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      const instance = new WebSocketClient(url, { headers, followRedirects: false });
      socket = instance;
      instance.on("message", (data, binary) => {
        if (socket !== instance) return;
        if (binary) {
          instance.close();
          return;
        }
        try {
          const message: unknown = JSON.parse(data.toString());
          if (!isObject(message) || message.jsonrpc !== "2.0")
            throw new Error("Invalid JSON-RPC message");
          if (message.method === "trip.changed") {
            const change = parseTripChange(message.params);
            if (ready) callbacks.onChange(change);
            else notices.push(change);
          } else if (typeof message.id === "number") {
            const call = pending.get(message.id);
            if (!call) return;
            pending.delete(message.id);
            call.resolve(message);
          }
        } catch {
          instance.close();
        }
      });
      instance.once("error", (error) => {
        disconnect(error, instance);
        instance.terminate();
      });
      instance.once("close", () => disconnect(new Error("WebSocket disconnected"), instance));
      instance.once("open", () => {
        if (socket !== instance) return;
        // Only RPC on this socket waits for the server to attach its change listener.
        void send(instance, "trip.read", { select: { kind: "snapshot" } })
          .then((snapshot) => {
            if (socket !== instance) return;
            if (snapshot.kind !== "snapshot") throw new Error("Invalid trip snapshot");
            attempts = 0;
            ready = true;
            callbacks.onRefetch(snapshot);
            for (const notice of notices) callbacks.onChange(notice);
            notices.length = 0;
          })
          .catch((error: unknown) => {
            disconnect(error instanceof Error ? error : new Error("Trip refetch failed"), instance);
            instance.close();
          });
      });
    } catch (error) {
      disconnect(error instanceof Error ? error : new Error("WebSocket connection failed"));
    }
  };
  void connect();

  return {
    call<M extends ExternalMethod>(method: M, params: MethodParams<M>): Promise<MethodResult<M>> {
      if (!ready || !socket || socket.readyState !== socket.OPEN) {
        return Promise.reject(new Error("WebSocket is not connected; wait for onRefetch"));
      }
      return send(socket, method, params);
    },
    close() {
      closed = true;
      ready = false;
      notices.length = 0;
      clearTimeout(timer);
      socket?.close();
      socket = undefined;
      for (const call of pending.values()) call.reject(new Error("WebSocket closed"));
      pending.clear();
    },
  };
}
