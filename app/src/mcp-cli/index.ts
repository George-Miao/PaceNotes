#!/usr/bin/env bun
import { createInterface } from "node:readline";
import appPackage from "../../package.json" with { type: "json" };
import { createGrantStore } from "./credentials";
import { createMcpTransport, type McpTransport } from "./transport";

type RpcMessage = {
  jsonrpc: "2.0";
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

const usage = `Usage: pacenotes-mcp [--logout | --version | --help]

Set PACENOTES_MCP_BASE_URL to your PaceNotes server origin (HTTPS except on loopback).
The proxy connects to /mcp. For an existing trip, pass tripId in the tool arguments.
Use the ID from the trip link or the id from trip.create.
Set PACENOTES_API_KEY for unattended use. Without a key, the proxy opens your browser
only if the server requires sign-in.
Refresh tokens use the OS credential store, or process memory if it is unavailable.
Only PACENOTES_MCP_ALLOW_PLAINTEXT=1 permits a private plaintext file as fallback.
Stop other proxies and use --logout with just the base URL to forget local authorization.
Revoke a grant or key under /auth/account on the server to invalidate it everywhere.
`;

function notice(text: string) {
  process.stderr.write(`${text}\n`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--version") {
    process.stdout.write(`${appPackage.version}\n`);
    return;
  }
  if (args.length === 1 && (args[0] === "--help" || args[0] === "-h")) {
    process.stdout.write(usage);
    return;
  }
  const logout = args.length === 1 && args[0] === "--logout";
  if (args.length && !logout) {
    notice(usage);
    process.exitCode = 2;
    return;
  }
  const base = URL.parse(process.env.PACENOTES_MCP_BASE_URL ?? "");
  if (
    !base ||
    base.username ||
    base.password ||
    base.pathname !== "/" ||
    base.search ||
    base.hash ||
    (base.protocol !== "https:" &&
      !(base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)))
  ) {
    notice("Set PACENOTES_MCP_BASE_URL to an HTTPS origin without a path (HTTP on loopback only).");
    process.exitCode = 2;
    return;
  }
  const store = createGrantStore(base.origin, {
    allowPlaintext: process.env.PACENOTES_MCP_ALLOW_PLAINTEXT === "1",
    notice,
  });
  if (logout) {
    if (await store.logout()) notice("Forgot this server's locally stored OAuth credentials.");
    else {
      notice(
        "Plaintext cache removed. Unlock the OS credential store and repeat --logout to check it.",
      );
      process.exitCode = 1;
    }
    return;
  }
  const endpoint = new URL("/mcp", base);
  const lifetime = new AbortController();
  const apiKey = process.env.PACENOTES_API_KEY;
  const send = createMcpTransport(endpoint, {
    store,
    signal: lifetime.signal,
    ...(apiKey === undefined ? {} : { apiKey }),
    notice,
  });
  runProxy(send, lifetime);
}

void main().catch(() => {
  // Errors from URL, fetch, keyring and validation libraries can include secrets.
  notice("Could not start the PaceNotes proxy. Check --help, credentials, and cache permissions.");
  process.exitCode = 1;
});

function runProxy(forward: McpTransport, lifetime: AbortController) {
  let version = "2026-07-28";
  let sessionId: string | null = null;
  let legacyNotifications: { controller: AbortController; ready: Promise<void> } | undefined;
  const legacySubscriptions = new Set<string>();
  const activeSubscriptions = new Map<string | number | null, AbortController>();
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const connection = new AbortController();
  const send = (message: unknown) => {
    if (!connection.signal.aborted) process.stdout.write(`${JSON.stringify(message)}\n`);
  };

  // Notices have no replay. Only the host can rebuild its view after a gap.
  function disconnect() {
    if (lifetime.signal.aborted) return;
    notice("Remote MCP connection lost. Reconnect, subscribe, and read a new trip snapshot.");
    process.exitCode = 1;
    connection.abort();
    input.close();
    process.stdin.destroy();
  }

  const headers = (message: RpcMessage): Headers => {
    const requestHeaders = new Headers({
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "MCP-Protocol-Version": version,
    });
    if (sessionId && version === "2025-11-25" && message.method !== "initialize")
      requestHeaders.set("Mcp-Session-Id", sessionId);
    if (version === "2026-07-28" && message.method) {
      requestHeaders.set("Mcp-Method", message.method);
      const name =
        message.method === "tools/call"
          ? message.params?.name
          : message.method === "resources/read"
            ? message.params?.uri
            : undefined;
      if (typeof name === "string") {
        const safe =
          /^[\x20-\x7e]+$/.test(name) &&
          name.trim() === name &&
          !(name.startsWith("=?base64?") && name.endsWith("?="));
        requestHeaders.set(
          "Mcp-Name",
          safe ? name : `=?base64?${Buffer.from(name).toString("base64")}?=`,
        );
      }
    }
    return requestHeaders;
  };

  function eventStream(response: Response) {
    return response.ok &&
      /^text\/event-stream(?:\s*;|$)/i.test(response.headers.get("content-type") ?? "")
      ? response.body
      : null;
  }

  async function readEvents(
    stream: ReadableStream<Uint8Array>,
    signal: AbortSignal,
    listenId?: RpcMessage["id"],
  ) {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let data: string[] = [];
    try {
      while (!signal.aborted) {
        const chunk = await reader.read();
        if (chunk.done || signal.aborted) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        let newline = buffer.indexOf("\n");
        while (newline !== -1) {
          const line = buffer.slice(0, newline).replace(/\r$/, "");
          buffer = buffer.slice(newline + 1);
          if (!line) {
            if (data.length) {
              const message: unknown = JSON.parse(data.join("\n"));
              if (
                !message ||
                typeof message !== "object" ||
                !("jsonrpc" in message) ||
                message.jsonrpc !== "2.0"
              )
                throw new Error("Invalid remote MCP event");
              send(message);
              if (
                listenId !== undefined &&
                "id" in message &&
                message.id === listenId &&
                ("result" in message || "error" in message)
              )
                return true;
              data = [];
            }
          } else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
          newline = buffer.indexOf("\n");
        }
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
  }

  async function listen(
    stream: ReadableStream<Uint8Array>,
    signal: AbortSignal,
    listenId?: RpcMessage["id"],
  ) {
    try {
      if (await readEvents(stream, signal, listenId)) return;
    } catch {
      // A read error and an unexpected end of the stream both leave a gap.
    }
    if (!signal.aborted) disconnect();
  }

  function startLegacyNotifications(id: string) {
    const controller = new AbortController();
    const ready = forward({
      method: "GET",
      headers: {
        Accept: "text/event-stream",
        "MCP-Protocol-Version": "2025-11-25",
        "Mcp-Session-Id": id,
      },
      signal: controller.signal,
    }).then(
      (response) => {
        if (controller.signal.aborted) return;
        const stream = eventStream(response);
        if (!stream) return disconnect();
        void listen(stream, controller.signal);
      },
      () => {
        if (!controller.signal.aborted) disconnect();
      },
    );
    return { controller, ready };
  }

  async function relay(message: RpcMessage) {
    if (message.method === "initialize" && message.params?.protocolVersion === "2025-11-25")
      version = "2025-11-25";
    else if (
      message.params?._meta &&
      typeof message.params._meta === "object" &&
      "io.modelcontextprotocol/protocolVersion" in message.params._meta &&
      typeof message.params._meta["io.modelcontextprotocol/protocolVersion"] === "string"
    ) {
      version = message.params._meta["io.modelcontextprotocol/protocolVersion"];
    }
    if (message.method === "notifications/cancelled") {
      const requested = message.params?.requestId;
      if (typeof requested === "number" || typeof requested === "string") {
        activeSubscriptions.get(requested)?.abort();
        activeSubscriptions.delete(requested);
      }
      return;
    }
    const listenId = message.method === "subscriptions/listen" ? message.id : undefined;
    const abort = listenId === undefined ? connection : new AbortController();
    if (listenId !== undefined) activeSubscriptions.set(listenId, abort);
    try {
      const requestHeaders = headers(message);
      const response = await forward({
        method: "POST",
        headers: requestHeaders,
        body: JSON.stringify(message),
        signal: abort.signal,
      });
      if (abort.signal.aborted) return;
      if (response.status === 404 && requestHeaders.has("Mcp-Session-Id")) return disconnect();
      if (response.status === 202 && listenId === undefined) return;
      const stream = eventStream(response);
      if (stream) {
        if (listenId !== undefined) await listen(stream, abort.signal, listenId);
        else await readEvents(stream, abort.signal);
        return;
      }
      const raw: unknown = await response.json();
      if (!raw || typeof raw !== "object" || !("jsonrpc" in raw) || raw.jsonrpc !== "2.0")
        throw new Error("Invalid remote MCP response");
      if ("result" in raw) {
        if (message.method === "initialize") {
          legacyNotifications?.controller.abort();
          legacyNotifications = undefined;
          legacySubscriptions.clear();
          sessionId = response.headers.get("mcp-session-id");
        } else if (message.method === "resources/subscribe") {
          if (lifetime.signal.aborted) return;
          if (!sessionId || typeof message.params?.uri !== "string") return disconnect();
          legacySubscriptions.add(message.params.uri);
          // The host can safely read a snapshot as soon as it receives the reply.
          legacyNotifications ??= startLegacyNotifications(sessionId);
          const listener = legacyNotifications;
          await listener.ready;
          if (listener.controller.signal.aborted) return;
        } else if (message.method === "resources/unsubscribe") {
          if (typeof message.params?.uri === "string")
            legacySubscriptions.delete(message.params.uri);
          if (!legacySubscriptions.size) {
            legacyNotifications?.controller.abort();
            legacyNotifications = undefined;
          }
        }
      }
      if (!abort.signal.aborted) send(raw);
    } catch {
      if (abort.signal.aborted) return;
      if (listenId !== undefined || message.method === "resources/subscribe") return disconnect();
      if (message.id !== undefined) {
        send({
          jsonrpc: "2.0",
          id: message.id,
          error: { code: -32603, message: "Remote MCP request failed" },
        });
      }
    } finally {
      if (listenId !== undefined && activeSubscriptions.get(listenId) === abort)
        activeSubscriptions.delete(listenId);
    }
  }

  input.on("line", (line) => {
    if (connection.signal.aborted) return;
    try {
      const value: unknown = JSON.parse(line);
      if (
        !value ||
        typeof value !== "object" ||
        !("jsonrpc" in value) ||
        value.jsonrpc !== "2.0" ||
        !("method" in value) ||
        typeof value.method !== "string"
      ) {
        send({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32600, message: "Invalid JSON-RPC request" },
        });
        return;
      }
      void relay(value as RpcMessage);
    } catch {
      send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Invalid JSON" } });
    }
  });
  input.on("close", () => {
    lifetime.abort();
    legacyNotifications?.controller.abort();
    for (const abort of activeSubscriptions.values()) abort.abort();
  });
}
