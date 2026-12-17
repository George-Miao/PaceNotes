import { randomBytes, randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import contract from "../../../openrpc.json" with { type: "json" };
import {
  accept,
  changesUri,
  connect,
  createTrip,
  legacy,
  mcpServer,
  meta,
  modern,
} from "../../../tests/support/mcp";

const headers = {
  Accept: accept,
  "Content-Type": "application/json",
  "Mcp-Protocol-Version": modern,
  "Mcp-Method": "tools/list",
};
const list = { jsonrpc: "2.0", id: "discovery", method: "tools/list", params: { _meta: meta } };
const tool = z.object({
  name: z.string(),
  description: z.string().trim().min(1),
  inputSchema: z.object({
    type: z.literal("object"),
    required: z.array(z.string()),
    properties: z.record(z.string(), z.unknown()),
  }),
  outputSchema: z.object({ type: z.literal("object") }),
});

async function rejected(
  response: Response,
  status: number,
  code: number,
  id: string | number | null = null,
) {
  expect(response.status).toBe(status);
  const result: unknown = await response.json();
  expect(result).toMatchObject({
    jsonrpc: "2.0",
    id,
    error: { code, message: expect.any(String) },
  });
  expect(result).not.toHaveProperty("result");
  return result;
}

describe.skipIf(!process.env.PACENOTES_MCP_TEST_DATABASE_URL)("PaceNotes MCP over HTTP", () => {
  const origin = mcpServer();
  function post(body: BodyInit, overrides: Record<string, string> = {}, suffix = "") {
    return fetch(`${origin()}/mcp${suffix}`, {
      method: "POST",
      headers: { ...headers, ...overrides },
      body,
    });
  }
  it("serves MCP only at /mcp, not at the old bootstrap or trip paths", async () => {
    const id = randomBytes(16).toString("base64url");
    for (const suffix of ["/v1/bootstrap", `/v1/trips/${id}`]) {
      const response = await post(JSON.stringify(list), {}, suffix);
      expect(response.status).toBe(404);
      await response.body?.cancel();
    }
  });

  for (const version of [modern, legacy] as const) {
    it(`publishes link-only tools and requires tripId only for trip operations with ${version}`, async () => {
      const client = await connect(origin(), version);
      const result = await client.rpc("tools/list");
      if (version === modern)
        expect(result).toMatchObject({ resultType: "complete", ttlMs: 0, cacheScope: "private" });
      else expect(Object.keys(result)).toEqual(["tools"]);
      const tools = z.array(tool).parse(result.tools);
      const linkTools = contract.methods.filter(({ name }) => !name.startsWith("gohan."));
      expect(tools.map(({ name }) => name).sort()).toEqual(
        linkTools.map(({ name }) => name).sort(),
      );
      await client.error("gohan.search", { wanted: true }, -32003);
      await client.error("gohan.setWanted", { id: "cafe", wanted: true }, -32003);
      await client.error(
        "gohan.nearItem",
        { tripId: randomBytes(16).toString("base64url"), itemId: "stop" },
        -32003,
      );
      for (const method of linkTools) {
        const { name, params } = method;
        const schema = tools.find((entry) => entry.name === name)?.inputSchema;
        if (!schema) throw new Error(`No input schema for ${name}`);
        const extra = method["x-requires-trip"] ? ["tripId"] : [];
        expect(Object.keys(schema.properties).sort(), name).toEqual(
          [...extra, ...params.map((param) => param.name)].sort(),
        );
        expect(schema.required.sort(), name).toEqual(
          [...extra, ...params.filter((param) => param.required).map((param) => param.name)].sort(),
        );
      }
      expect(await client.error("place.search", { query: "  " }, -32602)).toMatchObject({
        issues: [{ path: "query" }],
      });
      await client.error("place.search", { query: "Station" }, -32052);
      for (const name of ["trip.delete", "constructor"]) {
        const response = await client.request("tools/call", { name, arguments: {} });
        expect(await response.json()).toMatchObject({ error: { code: -32602 } });
      }
      for (const args of [null, [], "not an object"]) {
        const response = await client.request("tools/call", {
          name: "place.search",
          arguments: args,
        });
        expect(await response.json()).toMatchObject({ error: { code: -32602 } });
      }
      const missing = "pacenotes://trip/missing";
      const response = await client.request("resources/read", { uri: missing });
      expect(await response.json()).toMatchObject({
        error: { code: version === modern ? -32602 : -32002, data: { uri: missing } },
      });
    });

    it(`selects a trip on each call and never lists private links with ${version}`, async () => {
      const client = await connect(origin(), version);
      const select = { kind: "snapshot" };
      const { id: tripId } = await client.call("trip.create", {
        idempotencyKey: randomUUID(),
        startDate: "2027-01-01",
        endDate: "2027-01-02",
        destination: { placeId: "station" },
        timeZone: "UTC",
      });
      const other = await createTrip(origin());
      for (const id of [tripId, other, tripId]) {
        const result = await client.rpc("tools/call", {
          name: "trip.read",
          arguments: { tripId: id, select },
        });
        expect(result.structuredContent).toMatchObject({ snapshot: { id } });
      }
      for (const invalid of [undefined, "short", null, 7, `${origin()}/trips/${tripId}`]) {
        await client.error("trip.read", { tripId: invalid, select }, -32602);
      }
      await client.error("place.search", { tripId, query: "Station" }, -32602);
      expect(await client.rpc("resources/list")).toMatchObject({ resources: [] });
      expect(await client.rpc("resources/templates/list")).toMatchObject({
        resourceTemplates: [{ uriTemplate: "pacenotes://trip/{tripId}/changes" }],
      });
    });
  }

  it("recovers a created trip across protocols but rejects a changed or weak key", async () => {
    const creator = await connect(origin(), legacy);
    const retry = await connect(origin(), modern);
    const params = {
      idempotencyKey: randomUUID(),
      startDate: "2027-01-01",
      endDate: "2027-01-30",
      destination: { placeId: "station" },
      timeZone: "UTC",
    };
    await creator.error("trip.create", { ...params, idempotencyKey: "a".repeat(32) }, -32602);
    const trip = await creator.call("trip.create", params);
    expect(trip.url === `${origin()}/trips/${trip.id}`).toBe(true);
    const recovered = await retry.call("trip.create", params);
    expect(recovered.id === trip.id && recovered.url === trip.url).toBe(true);
    expect(await retry.error("trip.create", { ...params, title: "Another trip" }, -32009)).toEqual({
      current: null,
      version: null,
    });
    const scoped = await connect(origin(), modern, trip.id);
    const { snapshot } = await scoped.read({ kind: "snapshot" });
    expect(snapshot.days.at(-1)?.date).toBe(params.endDate);
    expect(snapshot.title).toBe("");
  });

  it("rejects unknown, expired or missing sessions without closing another session", async () => {
    const scoped = await connect(origin(), legacy);
    const other = await connect(origin(), legacy);
    const session = scoped.session;
    if (!session) throw new Error("Missing legacy session");
    const legacyHeaders = { ...headers, "Mcp-Protocol-Version": legacy };
    const authenticated = { ...legacyHeaders, "Mcp-Session-Id": session };
    const body = JSON.stringify({ jsonrpc: "2.0", id: 0, method: "tools/list" });
    await rejected(
      await fetch(scoped.url, { method: "POST", headers: legacyHeaders, body }),
      400,
      -32003,
      0,
    );
    const unknown = { ...legacyHeaders, "Mcp-Session-Id": randomUUID() };
    await rejected(
      await fetch(scoped.url, { method: "POST", headers: unknown, body }),
      404,
      -32003,
      0,
    );
    expect((await fetch(scoped.url, { method: "DELETE", headers: unknown })).status).toBe(404);
    expect(await scoped.rpc("ping")).toEqual({});
    expect((await fetch(scoped.url, { method: "DELETE", headers: authenticated })).status).toBe(
      204,
    );
    await rejected(
      await fetch(scoped.url, { method: "POST", headers: authenticated, body }),
      404,
      -32003,
      0,
    );
    expect(await other.rpc("ping")).toEqual({});
    const absent = await connect(origin(), modern, randomBytes(16).toString("base64url"));
    await absent.error("trip.read", { select: { kind: "snapshot" } }, -32004);
  });

  it("permits only configured origins and does not cache the private endpoint", async () => {
    const url = `${origin()}/mcp`;
    const preflight = await fetch(url, {
      method: "OPTIONS",
      headers: { Origin: origin(), "Access-Control-Request-Method": "POST" },
    });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe(origin());
    expect(preflight.headers.get("access-control-allow-headers")?.toLowerCase()).toContain(
      "mcp-session-id",
    );
    const body = JSON.stringify(list);
    const accepted = await post(body, { Origin: origin() });
    expect(accepted.status).toBe(200);
    expect(accepted.headers.get("access-control-allow-origin")).toBe(origin());
    expect(accepted.headers.get("vary")).toContain("Origin");
    expect(accepted.headers.get("cache-control")).toBe("no-store");
    expect(accepted.headers.get("referrer-policy")).toBe("no-referrer");
    expect(accepted.headers.has("mcp-session-id")).toBe(false);
    await accepted.body?.cancel();
    for (const Origin of ["null", `${origin()}.invalid`, "https://untrusted.example"]) {
      const denied = await post(body, { Origin });
      expect(denied.status).toBe(403);
      expect(denied.headers.has("access-control-allow-origin")).toBe(false);
    }
    await rejected(await post(body, {}, "?trip=invalid"), 400, -32600);
  });

  it("rejects malformed envelopes, invalid UTF-8 and invalid media types", async () => {
    for (const value of [
      null,
      [list],
      { ...list, id: null },
      { ...list, params: [] },
      { ...list, jsonrpc: "1.0" },
    ]) {
      await rejected(await post(JSON.stringify(value)), 400, -32600);
    }
    await rejected(await post("{"), 400, -32700);
    // A replacement character would leave this JSON string valid.
    await rejected(await post(Uint8Array.of(34, 0xc3, 34)), 400, -32700);
    const body = JSON.stringify(list);
    await rejected(await post(body, { "Content-Type": "text/plain" }), 415, -32600);
    for (const Accept of ["application/json", "text/event-stream"]) {
      await rejected(await post(body, { Accept }), 406, -32600);
    }
  });

  it("enforces the 1 MiB limit in bytes even when the last character uses two bytes", async () => {
    const body = JSON.stringify({ ...list, padding: "" });
    const full = body.replace('"padding":""', `"padding":"${"a".repeat(1_048_576 - body.length)}"`);
    const exact = await post(full);
    expect(exact.status).toBe(200);
    expect(await exact.json()).toMatchObject({ id: list.id, result: { ttlMs: 0 } });
    await rejected(await post(`${full.slice(0, -3)}é"}`), 413, -32600);
  });

  it("distinguishes invalid metadata, a mismatched header and an unsupported version", async () => {
    for (const _meta of [
      undefined,
      [],
      { ...meta, "io.modelcontextprotocol/clientCapabilities": [] },
      { ...meta, "io.modelcontextprotocol/clientInfo": null },
    ]) {
      await rejected(
        await post(JSON.stringify({ ...list, params: { _meta } })),
        400,
        -32602,
        list.id,
      );
    }
    const wrong = { _meta: { ...meta, "io.modelcontextprotocol/protocolVersion": legacy } };
    await rejected(await post(JSON.stringify({ ...list, params: wrong })), 400, -32020, list.id);
    const version = "2099-01-01";
    const unknown = await post(JSON.stringify(list), { "Mcp-Protocol-Version": version });
    expect(await rejected(unknown, 400, -32022, list.id)).toMatchObject({
      error: { data: { requested: version, supported: expect.arrayContaining([modern, legacy]) } },
    });
    const body = JSON.stringify({
      ...list,
      method: "tools/call",
      params: { ...list.params, name: "place.search", arguments: { query: "" } },
    });
    const encoded = `=?base64?${Buffer.from("place.search").toString("base64")}?=`;
    const call = (value: string) => post(body, { "Mcp-Method": "tools/call", "Mcp-Name": value });
    const decoded = await call(encoded);
    expect(decoded.status).toBe(200);
    expect(await decoded.json()).toMatchObject({ id: list.id, result: { isError: true } });
    await rejected(await call(encoded.replace("?=", "!?=")), 400, -32020, list.id);
  });

  it("rejects an oversized set of subscriptions before opening any trip", async () => {
    const client = await connect(origin(), modern);
    const resourceSubscriptions = Array.from({ length: 33 }, () =>
      changesUri(randomBytes(16).toString("base64url")),
    );
    const response = await client.request("subscriptions/listen", {
      notifications: { resourceSubscriptions },
    });
    await rejected(response, 200, -32602, 1);
  });

  it("does not execute a tool sent as a notification", async () => {
    const trip = await createTrip(origin());
    const client = await connect(origin(), modern, trip);
    const { versions } = await client.read({ kind: "snapshot" });
    const name = "trip.update";
    const response = await fetch(client.url, {
      method: "POST",
      headers: { ...headers, "Mcp-Method": "tools/call", "Mcp-Name": name },
      body: JSON.stringify({
        jsonrpc: "2.0",
        method: "tools/call",
        params: {
          _meta: meta,
          name,
          arguments: { tripId: trip, expected: versions.trip, patch: { title: "Ignored" } },
        },
      }),
    });
    expect(response.status).toBe(202);
    expect(await response.text()).toBe("");
    expect((await client.read({ kind: "snapshot" })).versions.trip).toBe(versions.trip);
    const malformed = await client.request("subscriptions/listen", {
      notifications: { resourceSubscriptions: [changesUri(trip), 7] },
    });
    await rejected(malformed, 200, -32602, 3);
  });
});
