import type { WebSocketLike } from "@hocuspocus/server";
import { defineWebSocketHandler } from "nitro";
import { hocuspocus, syncSessions } from "../../src/sync/hocuspocus";

type ClientConnection = ReturnType<typeof hocuspocus.handleConnection>;

const connections = new Map<string, ClientConnection>();

export default defineWebSocketHandler({
  upgrade: (request) => syncSessions.upgrade(request),
  open(peer) {
    const attached = syncSessions.attach(
      peer.request,
      peer.context?.webAccountId,
      (code, reason) => {
        peer.close(code, reason);
        connections.get(peer.id)?.handleClose({ code, reason });
        connections.delete(peer.id);
      },
    );
    if (!attached) return;
    const connection = hocuspocus.handleConnection(
      peer.websocket as unknown as WebSocketLike,
      peer.request,
    );
    connections.set(peer.id, connection);
  },
  message(peer, message) {
    connections.get(peer.id)?.handleMessage(message.uint8Array());
  },
  close(peer, details) {
    syncSessions.detach(peer.request);
    connections.get(peer.id)?.handleClose({ code: details.code, reason: details.reason });
    connections.delete(peer.id);
  },
  error(peer) {
    syncSessions.detach(peer.request);
    connections.get(peer.id)?.handleClose({ code: 1011, reason: "WebSocket error" });
    connections.delete(peer.id);
    console.error("Hocuspocus WebSocket error");
  },
});
