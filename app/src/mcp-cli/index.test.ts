import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer, type RequestListener, type ServerResponse } from "node:http";
import { createInterface } from "node:readline";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";
import { expect, it, onTestFinished } from "vitest";

const trip = "private-trip-capability-123";
const key = "private-unattended-key";
const uri = "pacenotes://trip/changes";

async function startProxy(handler: RequestListener) {
  const remote = createServer(handler);
  remote.listen(0, "127.0.0.1");
  await once(remote, "listening");
  const address = remote.address();
  if (!address || typeof address === "string") throw new Error("No mock server port");
  const proxy = spawn(
    process.execPath,
    ["--import", "tsx", fileURLToPath(new URL("./index.ts", import.meta.url))],
    {
      cwd: new URL("../../", import.meta.url),
      env: {
        ...process.env,
        PACENOTES_MCP_BASE_URL: `http://127.0.0.1:${address.port}`,
        PACENOTES_MCP_TRIP_ID: trip,
        PACENOTES_MCP_BOOTSTRAP: "0",
        PACENOTES_API_KEY: key,
      },
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
  onTestFinished(() => {
    proxy.kill();
    remote.close();
    remote.closeAllConnections();
  });
  return proxy;
}

it("relays an unattended stdio call without putting the trip, key, or diagnostics on stdout", async () => {
  const rpc = { jsonrpc: "2.0", id: 27, method: "server/discover" };
  const result = { jsonrpc: "2.0", id: 27, result: { version: "2026-07-28" } };
  const seen: { url?: string; auth?: string; body: string }[] = [];
  const proxy = await startProxy(async (req, res) => {
    seen.push({
      ...(req.url === undefined ? {} : { url: req.url }),
      ...(req.headers.authorization === undefined ? {} : { auth: req.headers.authorization }),
      body: await text(req),
    });
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
  });
  const complete = Promise.all([text(proxy.stdout), text(proxy.stderr), once(proxy, "close")]);
  proxy.stdin.end(`${JSON.stringify(rpc)}\n`);
  const [stdout, stderr, [status]] = await complete;
  expect(status).toBe(0);
  expect(stdout).toBe(`${JSON.stringify(result)}\n`);
  expect(stderr).not.toContain(trip);
  expect(stderr).not.toContain(key);
  expect(seen).toEqual([
    { url: `/mcp/v1/trips/${trip}`, auth: `Bearer ${key}`, body: JSON.stringify(rpc) },
  ]);
});

async function host(protocol: "modern" | "legacy") {
  const opened = Promise.withResolvers<ServerResponse>();
  const proxy = await startProxy(async (req, res) => {
    if (req.method === "GET") return opened.resolve(res);
    const { id, method } = JSON.parse(await text(req));
    if (method === "subscriptions/listen") return opened.resolve(res);
    if (method === "initialize") res.setHeader("Mcp-Session-Id", "session");
    if (method === "resources/list" && req.headers["mcp-session-id"]) {
      res.writeHead(404, { "Content-Type": "application/json" }).end(
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          error: { code: -32003, message: "Expired session" },
        }),
      );
      return;
    }
    res
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify({ jsonrpc: "2.0", id, result: {} }));
  });
  const exit = once(proxy, "close").then(([status]) => status);
  const stderr = text(proxy.stderr);
  const output = createInterface({ input: proxy.stdout })[Symbol.asyncIterator]();
  const read = async () => {
    const line = await output.next();
    return line.done ? null : JSON.parse(line.value);
  };
  const send = (message: object) =>
    proxy.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const legacy = protocol === "legacy";
  if (legacy) {
    send({ id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } });
    expect(await read()).toMatchObject({ id: 1, result: {} });
  }
  const subscribe = () => {
    send(
      legacy
        ? { id: 2, method: "resources/subscribe", params: { uri } }
        : {
            id: 2,
            method: "subscriptions/listen",
            params: { notifications: { resourceSubscriptions: [uri] } },
          },
    );
    return opened.promise;
  };
  const open = async () => {
    const stream = await subscribe();
    const ack = { jsonrpc: "2.0", method: "notifications/subscriptions/acknowledged" };
    stream.writeHead(200, { "Content-Type": "text/event-stream" });
    stream.write(legacy ? ": connected\n\n" : `data: ${JSON.stringify(ack)}\n\n`);
    expect(await read()).toEqual(legacy ? { jsonrpc: "2.0", id: 2, result: {} } : ack);
    return stream;
  };
  return { exit, stderr, read, send, subscribe, open, end: () => proxy.stdin.end() };
}

for (const protocol of ["modern", "legacy"] as const) {
  it.each(["EOF", "read error"])(`ends ${protocol} stdio on unexpected stream %s`, async (loss) => {
    const client = await host(protocol);
    const stream = await client.open();
    if (loss === "EOF") stream.end();
    else stream.destroy();
    expect(await client.exit).toBe(1);
    const warning = await client.stderr;
    expect(warning).toContain("Reconnect");
    expect(warning).not.toContain(trip);
    expect(warning).not.toContain(key);
    expect(await client.read()).toBeNull();
  });

  it(`keeps ${protocol} stdio open when the host cancels a subscription`, async () => {
    const client = await host(protocol);
    const stream = await client.open();
    const stopped = once(stream, "close");
    if (protocol === "modern") {
      client.send({ method: "notifications/cancelled", params: { requestId: 2 } });
    } else {
      client.send({ id: 3, method: "resources/unsubscribe", params: { uri } });
      expect(await client.read()).toMatchObject({ id: 3, result: {} });
    }
    await stopped;
    client.send({ id: 4, method: "tools/list" });
    expect(await client.read()).toMatchObject({ id: 4, result: {} });
    client.end();
    expect(await client.exit).toBe(0);
  });
}

it("does not confirm a legacy subscription when the GET stream fails to open", async () => {
  const client = await host("legacy");
  const stream = await client.subscribe();
  stream.writeHead(404).end();
  expect(await client.exit).toBe(1);
  expect(await client.read()).toBeNull();
});

it("ends stdio on the first expired session response instead of reusing the session", async () => {
  const client = await host("legacy");
  client.send({ id: 2, method: "resources/list" });
  expect(await client.exit).toBe(1);
  expect(await client.stderr).toContain("Reconnect");
  expect(await client.read()).toBeNull();
});
