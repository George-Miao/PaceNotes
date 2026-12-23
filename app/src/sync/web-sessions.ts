import type {
  beforeHandleMessagePayload,
  connectedPayload,
  Extension,
  onAuthenticatePayload,
} from "@hocuspocus/server";
import { sql } from "../db/client.js";
import { rememberTrip } from "../db/trip-history.js";
import { authConfig } from "../features/auth/config.server.js";
import { getSession } from "../features/auth/session.server.js";

type Disconnect = (code: number, reason: string) => void;

type PeerSession = {
  accountId: string;
  disconnect: Disconnect | null;
  documents: number;
  checking: boolean;
};

const sessionEnded = { code: 4401, reason: "Web session ended" };

function reject(status: number) {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

/** Own the browser socket lease, not just its document: revocation also disconnects
 * idle and multiplexed sockets. Each document authentication and incoming frame
 * rechecks the session before Hocuspocus can release data or apply a queued edit. */
export class WebSessions implements Extension {
  private peers = new Map<Request, PeerSession>();
  private listener: Promise<{ unlisten(): Promise<void> }> | undefined;
  private timer: NodeJS.Timeout | undefined;

  async upgrade(request: Request) {
    const config = authConfig();
    if (!config) return;
    if (request.headers.get("origin") !== config.origin) return reject(403);
    try {
      const account = await getSession(request.headers);
      if (!account) return reject(401);
      this.listener ??= sql
        .listen("pacenotes_session_revoked", this.recheck, () => this.recheck())
        .catch((error) => {
          this.listener = undefined;
          throw error;
        });
      await this.listener;
      return { context: { webAccountId: account.id } };
    } catch {
      return reject(503);
    }
  }

  attach(request: Request, accountId: unknown, disconnect: Disconnect): boolean {
    if (!authConfig()) return true;
    // accountId comes from the successful upgrade's server-side peer context only.
    if (typeof accountId !== "string") {
      disconnect(sessionEnded.code, sessionEnded.reason);
      return false;
    }
    const peer = { accountId, disconnect, documents: 0, checking: false };
    this.peers.set(request, peer);
    this.timer ??= setInterval(this.recheck, 2_000).unref();
    // Cover a revocation between upgrade and open, before the first document message.
    void this.validate(request, peer);
    return true;
  }

  // A socket can close while several document queues still need the session.
  // Stop new authentication, but keep the lease and its revocation checks.
  close(request: Request) {
    const peer = this.peers.get(request);
    if (!peer) return;
    peer.disconnect = null;
    if (peer.documents === 0) this.detach(request);
  }

  async connected({ request, connection }: connectedPayload) {
    const peer = this.peers.get(request);
    if (!peer) return;
    peer.documents++;
    connection.onClose(async () => {
      await connection.waitForPendingMessages();
      peer.documents--;
      if (!peer.disconnect && peer.documents === 0) this.detach(request);
    });
    await rememberTrip(peer.accountId, connection.document);
  }

  private detach(request: Request) {
    this.peers.delete(request);
    if (!this.peers.size && this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private async validate(request: Request, peer: PeerSession): Promise<boolean> {
    let valid = false;
    try {
      valid = (await getSession(request.headers))?.id === peer.accountId;
    } catch {
      // Never serve data on a session whose validity cannot be established.
    }
    if (this.peers.get(request) !== peer) return false;
    if (!valid) {
      this.detach(request);
      peer.disconnect?.(sessionEnded.code, sessionEnded.reason);
    }
    return valid;
  }

  private recheck = (accountId?: string) => {
    for (const [request, peer] of this.peers) {
      // Notifications always start a fresh read after commit. Don't pile up periodic probes.
      if (accountId !== undefined ? peer.accountId !== accountId : peer.checking) continue;
      peer.checking = true;
      void this.validate(request, peer).finally(() => {
        peer.checking = false;
      });
    }
  };

  private async require(request: Request, operation: "connect" | "message") {
    if (!authConfig()) return;
    const peer = this.peers.get(request);
    if (
      !peer ||
      !(await this.validate(request, peer)) ||
      (operation === "connect" && !peer.disconnect)
    )
      throw sessionEnded;
  }

  onAuthenticate({ request }: onAuthenticatePayload) {
    return this.require(request, "connect");
  }

  beforeHandleMessage({ connection }: beforeHandleMessagePayload) {
    return this.require(connection.request, "message");
  }

  async onDestroy() {
    for (const [request, peer] of this.peers) {
      this.detach(request);
      peer.disconnect?.(1001, "Server shutting down");
    }
    await (await this.listener)?.unlisten();
  }
}
