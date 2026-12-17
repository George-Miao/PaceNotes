import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { text } from "node:stream/consumers";
import { describe, expect, it, onTestFinished } from "vitest";
import { z } from "zod";
import appPackage from "../../../package.json" with { type: "json" };
import {
  changesUri,
  connect,
  createTrip,
  legacy,
  type McpVersion,
  mcpServer,
  modern,
  note,
} from "../../../tests/support/mcp";
import { externalResults, tripChangeSchema } from "./contract";

const clientInfo = { name: "stdio-test", version: "1.0.0" };
const serverInfo = {
  name: appPackage.name,
  version: appPackage.version,
  description: expect.stringMatching(/itinerar/i),
};
const instructions = expect.stringContaining('title: ""');
const capabilities = { tools: {}, resources: { subscribe: true, listChanged: false } };
const cache = { resultType: "complete", ttlMs: 0, cacheScope: "private" };

function startProxy(origin: string, tripId: string, version: McpVersion) {
  const uri = changesUri(tripId);
  // A key prevents the proxy from opening a browser or using the OS credential store.
  const key = randomUUID();
  const proxy = spawn(process.execPath, ["--import", "tsx", "src/mcp-cli/index.ts"], {
    cwd: new URL("../../../", import.meta.url),
    env: {
      PACENOTES_MCP_BASE_URL: origin,
      PACENOTES_API_KEY: key,
    },
    timeout: 15_000,
    killSignal: "SIGKILL",
  });
  const closed = once(proxy, "close");
  const stderr = text(proxy.stderr);
  const output = createInterface({ input: proxy.stdout })[Symbol.asyncIterator]();
  onTestFinished(async () => {
    if (proxy.exitCode === null && proxy.signalCode === null) proxy.kill("SIGKILL");
    await closed;
  });

  const metadata =
    version === modern
      ? {
          _meta: {
            "io.modelcontextprotocol/protocolVersion": version,
            "io.modelcontextprotocol/clientInfo": clientInfo,
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        }
      : {};
  function send(id: number | string | undefined, method: string, params: object = {}) {
    const message = { jsonrpc: "2.0", id, method, params: { ...params, ...metadata } };
    proxy.stdin.write(`${JSON.stringify(message)}\n`);
  }
  async function next(expected: string): Promise<unknown> {
    const line = await output.next();
    if (line.done) {
      const [status, signal] = await closed;
      throw new Error(`The proxy closed before ${expected} (${signal ?? status})`);
    }
    expect(line.value.includes(key), "The proxy disclosed its key").toBe(false);
    return JSON.parse(line.value);
  }
  async function rpc(id: number | string, method: string, params: object = {}) {
    send(id, method, params);
    const response = z.strictObject({
      jsonrpc: z.literal("2.0"),
      id: z.literal(id),
      result: z.record(z.string(), z.unknown()),
    });
    return response.parse(await next(method)).result;
  }
  async function discover() {
    if (version === legacy) {
      const params = { protocolVersion: version, clientInfo, capabilities: {} };
      expect(await rpc(1, "initialize", params)).toStrictEqual({
        protocolVersion: version,
        serverInfo,
        instructions,
        capabilities,
      });
      send(undefined, "notifications/initialized");
    } else {
      expect(await rpc(1, "server/discover")).toMatchObject({
        ...cache,
        supportedVersions: expect.arrayContaining([modern, legacy]),
        instructions,
        _meta: { "io.modelcontextprotocol/serverInfo": serverInfo },
        capabilities,
      });
    }
  }
  async function subscribe(id: number | string, uris = [uri]) {
    if (version === modern) {
      send(id, "subscriptions/listen", {
        notifications: { resourceSubscriptions: ["pacenotes://trip/unknown", ...uris] },
      });
      expect(await next("the subscription acknowledgment")).toStrictEqual({
        jsonrpc: "2.0",
        method: "notifications/subscriptions/acknowledged",
        params: {
          _meta: { "io.modelcontextprotocol/subscriptionId": id },
          notifications: { resourceSubscriptions: uris },
        },
      });
    } else {
      for (const uri of uris) {
        expect(await rpc(id, "resources/subscribe", { uri })).toStrictEqual({});
      }
    }
  }
  async function snapshot(id: number) {
    const result = await rpc(id, "tools/call", {
      name: "trip.read",
      arguments: { tripId, select: { kind: "snapshot" } },
    });
    const read = externalResults["trip.read"].parse(result.structuredContent);
    if (read.kind !== "snapshot") throw new Error("Expected a trip snapshot");
    expect(read.snapshot.id === tripId, "The proxy read a different trip").toBe(true);
    return read.snapshot;
  }
  async function updated(id: number | string, expectedUri = uri) {
    const _meta = { "io.modelcontextprotocol/subscriptionId": id };
    expect(await next("the change notice")).toStrictEqual({
      jsonrpc: "2.0",
      method: "notifications/resources/updated",
      params: version === modern ? { uri: expectedUri, _meta } : { uri: expectedUri },
    });
  }
  async function close() {
    proxy.stdin.end();
    expect(await closed).toEqual([0, null]);
    expect((await output.next()).done, "Unexpected output before close").toBe(true);
    const diagnostics = await stderr;
    expect(diagnostics.includes(tripId) || diagnostics.includes(key)).toBe(false);
  }
  return { discover, subscribe, snapshot, updated, send, rpc, next, close };
}

function changes(result: Record<string, unknown>, version: McpVersion, uri: string) {
  const [resource] = z.tuple([z.object({ text: z.string() })]).parse(result.contents);
  expect(result).toStrictEqual({
    ...(version === modern ? cache : {}),
    contents: [{ uri, mimeType: "application/json", text: resource.text }],
  });
  return z
    .strictObject({
      readTool: z.literal("trip.read"),
      change: tripChangeSchema.strict().nullable(),
    })
    .parse(JSON.parse(resource.text)).change;
}

describe.skipIf(!process.env.PACENOTES_MCP_TEST_DATABASE_URL)("MCP stdio proxy", () => {
  const origin = mcpServer();

  it("closes only the subscription when none of the requested notifications apply", async () => {
    const proxy = startProxy(origin(), await createTrip(origin()), modern);
    await proxy.discover();
    const id = "unavailable";
    const _meta = { "io.modelcontextprotocol/subscriptionId": id };
    proxy.send(id, "subscriptions/listen", { notifications: { toolsListChanged: true } });
    expect(await proxy.next("the empty filter")).toStrictEqual({
      jsonrpc: "2.0",
      method: "notifications/subscriptions/acknowledged",
      params: { _meta, notifications: {} },
    });
    expect(await proxy.next("the end of the subscription")).toStrictEqual({
      jsonrpc: "2.0",
      id,
      result: { resultType: "complete", _meta },
    });
    expect((await proxy.snapshot(2)).order).toEqual([]);
    await proxy.close();
  });

  for (const version of [modern, legacy] as const) {
    it(`tracks two trips on one ${version} connection`, { timeout: 20_000 }, async () => {
      const first = await createTrip(origin());
      const second = await createTrip(origin());
      const proxy = startProxy(origin(), first, version);
      await proxy.discover();
      await proxy.subscribe(2, [changesUri(first), changesUri(second)]);
      const editor = await connect(origin(), version, first);
      const other = await connect(origin(), version, second);
      await editor.call("item.create", { idempotencyKey: randomUUID(), item: note() });
      await proxy.updated(2);
      if (version === legacy) {
        await proxy.rpc(3, "resources/unsubscribe", { uri: changesUri(first) });
        await editor.call("item.create", { idempotencyKey: randomUUID(), item: note() });
      }
      const item = note();
      await other.call("item.create", { idempotencyKey: randomUUID(), item });
      await proxy.updated(2, changesUri(second));
      const result = await proxy.rpc(4, "resources/read", { uri: changesUri(second) });
      expect(changes(result, version, changesUri(second))?.items).toEqual([item.id]);
      await proxy.close();
    });

    it(`isolates live trip changes with ${version}`, { timeout: 20_000 }, async () => {
      const tripId = await createTrip(origin());
      const uri = changesUri(tripId);
      const editor = await connect(origin(), version, tripId);
      const otherTrip = await createTrip(origin());
      const other = await connect(origin(), version, otherTrip);
      const first = await editor.call("item.create", {
        idempotencyKey: randomUUID(),
        item: note(),
      });
      const proxy = startProxy(origin(), tripId, version);
      await proxy.discover();
      const catalog = await proxy.rpc("catalog", "tools/list");
      const tools = z.array(z.object({ name: z.string() })).parse(catalog.tools);
      expect(tools.some(({ name }) => name === "trip.read")).toBe(true);
      if (version === modern) expect(catalog).toMatchObject(cache);
      else expect(catalog).not.toHaveProperty("ttlMs");
      await proxy.subscribe(2);
      expect((await proxy.snapshot(3)).order).toEqual([first.record.id]);

      // The first snapshot includes earlier edits. The change stream must not repeat them.
      await other.call("item.create", { idempotencyKey: randomUUID(), item: note() });
      expect(changes(await proxy.rpc(4, "resources/read", { uri }), version, uri)).toBeNull();
      const item = note({ details: "Meet at the east entrance." });
      await editor.call("item.create", { idempotencyKey: randomUUID(), item });
      await proxy.updated(2);
      const created = {
        trip: false,
        order: true,
        alternatives: false,
        items: [item.id],
        tripmates: [],
        expenses: [],
        payments: [],
      };
      expect(changes(await proxy.rpc(5, "resources/read", { uri }), version, uri)).toEqual(created);
      const otherUri = changesUri(otherTrip);
      const separate = await other.rpc("resources/read", { uri: otherUri });
      expect(changes(separate, version, otherUri)).toBeNull();

      const remaining = version === modern ? "second" : 8;
      if (version === modern) {
        await proxy.subscribe(remaining);
        proxy.send(undefined, "notifications/cancelled", { requestId: 2 });
      } else {
        expect(await proxy.rpc(6, "resources/unsubscribe", { uri })).toStrictEqual({});
        await editor.call("item.create", { idempotencyKey: randomUUID(), item: note() });
      }
      // Read the next reply in sequence. An extra notice must fail the test.
      expect(await proxy.rpc(7, "resources/list")).toMatchObject({ resources: [] });
      if (version === legacy) await proxy.subscribe(remaining);
      expect((await proxy.snapshot(9)).items[item.id]?.details).toBe(item.details);
      await editor.call("item.update", {
        id: first.record.id,
        expected: first.version,
        patch: { title: "Walk to the station" },
      });
      await proxy.updated(remaining);
      expect(changes(await proxy.rpc(10, "resources/read", { uri }), version, uri)).toEqual({
        ...created,
        order: false,
        items: [first.record.id],
      });
      const alternatives = await editor.read({ kind: "alternatives" });
      await editor.call("alternatives.update", {
        expected: alternatives.version,
        change: {
          kind: "create",
          id: "dinner",
          name: "Dinner",
          dayId: "2027-11-07",
          optionId: "eat-out",
          optionName: "Restaurant",
          itemIds: [],
        },
      });
      await proxy.updated(remaining);
      expect(changes(await proxy.rpc(11, "resources/read", { uri }), version, uri)).toEqual({
        ...created,
        alternatives: true,
        order: false,
        items: [],
      });
      await proxy.close();
    });
  }
});
