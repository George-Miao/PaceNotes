import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { text } from "node:stream/consumers";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

it("relays an unattended stdio call without putting the trip, key, or diagnostics on stdout", async () => {
  const trip = "private-trip-capability-123";
  const key = "private-unattended-key";
  const rpc = { jsonrpc: "2.0", id: 27, method: "server/discover" };
  const result = { jsonrpc: "2.0", id: 27, result: { version: "2026-07-28" } };
  const seen: { url?: string; auth?: string; body: string }[] = [];
  const remote = createServer(async (req, res) => {
    seen.push({
      ...(req.url === undefined ? {} : { url: req.url }),
      ...(req.headers.authorization === undefined ? {} : { auth: req.headers.authorization }),
      body: await text(req),
    });
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
  });
  const ready = once(remote, "listening");
  remote.listen(0, "127.0.0.1");
  try {
    await ready;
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
    try {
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
    } finally {
      proxy.kill();
    }
  } finally {
    remote.close();
    remote.closeAllConnections();
  }
});
