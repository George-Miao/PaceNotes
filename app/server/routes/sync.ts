import type { WebSocketLike } from "@hocuspocus/server";
import { defineWebSocketHandler } from "nitro";
import { hocuspocus, syncSessions } from "../../src/sync/hocuspocus";

type ClientConnection = ReturnType<typeof hocuspocus.handleConnection>;

const connections = new WeakMap<Request, ClientConnection>();

function closeConnection(request: Request, code = 1000, reason = "") {
  const connection = connections.get(request);
  if (!connection) return;
  connections.delete(request);
  connection.handleClose({ code, reason });
  syncSessions.close(request);
}

export default defineWebSocketHandler({
  upgrade: (request) => syncSessions.upgrade(request),
  open(peer) {
    const attached = syncSessions.attach(
      peer.request,
      peer.context?.webAccountId,
      (code, reason) => {
        peer.close(code, reason);
        closeConnection(peer.request, code, reason);
      },
    );
    if (!attached) return;
    const connection = hocuspocus.handleConnection(
      peer.websocket as unknown as WebSocketLike,
      peer.request,
    );
    connections.set(peer.request, connection);
  },
  message(peer, message) {
    connections.get(peer.request)?.handleMessage(message.uint8Array());
  },
  close(peer, details) {
    closeConnection(peer.request, details.code, details.reason);
  },
  error(peer) {
    closeConnection(peer.request, 1011, "WebSocket error");
    peer.close(1011, "WebSocket error");
    console.error("Hocuspocus WebSocket error");
  },
});
