import {
  type Connection,
  Hocuspocus,
  IncomingMessage,
  MessageType,
  OutgoingMessage,
} from "@hocuspocus/server";
import { expect, it, onTestFinished, vi } from "vitest";
import * as Y from "yjs";
import { readTripDocument, setTripField } from "../features/collaboration/document";
import { WebSessions } from "./web-sessions";

type Account = { id: string } | null;
const getSession = vi.hoisted(() => vi.fn<() => Promise<Account>>());
vi.mock("../features/auth/config.server", () => ({
  authConfig: () => ({ origin: "https://trips.example" }),
}));
vi.mock("../features/auth/session.server", () => ({ getSession }));
vi.mock("../db/client", () => ({ sql: vi.fn() }));

const editor = { id: "editor" };

function openSocket() {
  getSession.mockReset().mockResolvedValue(editor);
  const sessions = new WebSessions();
  const request = new Request("https://trips.example/sync");
  const socket = { readyState: 1, send: vi.fn(), close: vi.fn() };
  let connected: (connection: Connection) => void;
  const server = new Hocuspocus({
    extensions: [sessions],
    connected: async ({ connection }) => connected(connection),
  });
  const client = server.handleConnection(socket, request);
  const close = () => {
    socket.readyState = 3;
    client.handleClose();
    sessions.close(request);
  };
  sessions.attach(request, editor.id, close);
  onTestFinished(async () => {
    close();
    await sessions.onDestroy();
  });

  async function openTrip(name: string) {
    const ready = Promise.withResolvers<Connection>();
    connected = ready.resolve;
    // The provider sends an empty token. The HTTP session authenticates the editor.
    const auth = new IncomingMessage(new Uint8Array());
    auth.writeVarString(name);
    auth.writeVarUint(MessageType.Auth);
    auth.writeVarUint(0);
    auth.writeVarString("");
    client.handleMessage(auth.toUint8Array());
    const connection = await ready.promise;
    const closed = Promise.withResolvers<string>();
    client.onClose((document) => {
      if (document === connection.document) closed.resolve(readTripDocument(document).title);
    });
    const local = new Y.Doc();
    function rename(title: string) {
      setTripField(local, "title", title);
      const frame = new OutgoingMessage(name)
        .createSyncMessage()
        .writeUpdate(Y.encodeStateAsUpdate(local));
      client.handleMessage(frame.toUint8Array());
    }
    return { rename, closed: closed.promise, drain: () => connection.waitForPendingMessages() };
  }

  return { close, openTrip, sessions };
}

it("applies queued edits on every trip before it releases a closed browser session", async () => {
  const socket = openSocket();
  const first = await socket.openTrip("first");
  const second = await socket.openTrip("second");
  const check = Promise.withResolvers<Account>();
  getSession.mockReturnValueOnce(check.promise);
  first.rename("Earlier edit");
  first.rename("Final edit");
  second.rename("Other trip");
  socket.close();
  await expect(second.closed).resolves.toBe("Other trip");
  check.resolve(editor);
  await expect(first.closed).resolves.toBe("Final edit");
});

it.each(["revoked", "different account", "shutdown"])(
  "rejects queued edits if access ends during the drain: %s",
  async (reason) => {
    const socket = openSocket();
    const trip = await socket.openTrip("trip");
    trip.rename("Saved title");
    await trip.drain();
    const check = Promise.withResolvers<Account>();
    const started = Promise.withResolvers<void>();
    getSession.mockImplementationOnce(() => {
      started.resolve();
      return check.promise;
    });
    trip.rename("Not authorized");
    await started.promise;
    socket.close();
    if (reason === "shutdown") await socket.sessions.onDestroy();
    check.resolve(reason === "shutdown" ? editor : reason === "revoked" ? null : { id: "other" });
    await expect(trip.closed).resolves.toBe("Saved title");
  },
);
