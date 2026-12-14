import { type ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { afterAll, beforeAll, expect, onTestFinished, vi } from "vitest";
import { z } from "zod";
import {
  type ExternalMethod,
  type ExternalParams,
  externalResults,
} from "../../src/features/external/contract";
import type { MethodResult, TripSelection } from "../../src/sdk";
import { listenLocal } from "./identity-provider";

export const modern = "2026-07-28";
export const legacy = "2025-11-25";
export type McpVersion = typeof modern | typeof legacy;
export function changesUri(tripId: string) {
  return `pacenotes://trip/${tripId}/changes`;
}
export const meta = {
  "io.modelcontextprotocol/protocolVersion": modern,
  "io.modelcontextprotocol/clientCapabilities": {},
};
export const accept = "application/json, text/event-stream";

// Each suite has a private schema, including its migration journal, receipts and rate limits.
export function mcpServer() {
  const schema = `mcp_test_${randomUUID().replaceAll("-", "")}`;
  let sql: postgres.Sql | undefined;
  let app: ChildProcess | undefined;
  let origin: string;
  beforeAll(async () => {
    const database = process.env.PACENOTES_MCP_TEST_DATABASE_URL;
    if (!database) throw new Error("A test database is required");
    const url = new URL(database);
    url.searchParams.set("search_path", schema);
    sql = postgres(url.href, { max: 1, onnotice: () => {} });
    await migrate(drizzle(sql), { migrationsFolder: "./drizzle", migrationsSchema: schema });
    const probe = createServer();
    origin = await listenLocal(probe);
    await probe[Symbol.asyncDispose]();
    app = spawn(process.execPath, [".output/server/index.mjs"], {
      env: {
        HOST: "127.0.0.1",
        PORT: new URL(origin).port,
        DATABASE_URL: url.href,
        RATE_LIMIT_SALT: randomUUID(),
        PACENOTES_EXTERNAL_ENABLED: "true",
        PACENOTES_EXTERNAL_ALLOWED_ORIGINS: origin,
      },
      stdio: "ignore",
    });
    await vi.waitUntil(
      async () => {
        if (app?.exitCode != null)
          throw new Error("The test server stopped. Run pnpm build first.");
        const response = await fetch(`${origin}/health/ready`).catch(() => null);
        await response?.body?.cancel();
        return response?.status === 200;
      },
      { timeout: 8_000 },
    );
  }, 15_000);
  afterAll(async () => {
    if (app && app.exitCode === null && app.signalCode === null) {
      const closed = once(app, "exit");
      app.kill("SIGKILL");
      await closed;
    }
    if (sql) {
      try {
        await sql`DROP SCHEMA IF EXISTS ${sql(schema)} CASCADE`;
      } finally {
        await sql.end();
      }
    }
  });
  return () => origin;
}

const reply = z.record(z.string(), z.unknown());
const failure = z.object({
  code: z.number().int(),
  message: z.string().min(1),
  data: z.unknown().optional(),
});
const content = z.tuple([z.object({ type: z.literal("text"), text: z.string() })]);

export async function connect(origin: string, version: McpVersion, tripId?: string) {
  const url = `${origin}/mcp`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: accept,
    "Mcp-Protocol-Version": version,
  };
  let session: string | undefined;
  let nextId = 0;
  function post(method: string, params: Record<string, unknown>, id?: number) {
    const named =
      method === "tools/call" ? params.name : method === "resources/read" ? params.uri : undefined;
    const modernHeaders: Record<string, string> = {};
    if (version === modern) {
      modernHeaders["Mcp-Method"] = method;
      if (typeof named === "string") modernHeaders["Mcp-Name"] = named;
    }
    return fetch(url, {
      method: "POST",
      headers: { ...headers, ...modernHeaders },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id,
        method,
        params: version === modern ? { _meta: meta, ...params } : params,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  }
  function request(method: string, params: Record<string, unknown> = {}) {
    return post(method, params, ++nextId);
  }
  async function rpc(method: string, params: Record<string, unknown> = {}) {
    const id = ++nextId;
    const response = await post(method, params, id);
    expect(response.status, method).toBe(200);
    const body: unknown = await response.json();
    return z
      .strictObject({ jsonrpc: z.literal("2.0"), id: z.literal(id), result: reply })
      .parse(body).result;
  }
  function tool(name: ExternalMethod, args: object) {
    const scoped = tripId && name !== "trip.create" && name !== "place.search";
    return rpc("tools/call", { name, arguments: scoped ? { tripId, ...args } : args });
  }
  async function call<M extends ExternalMethod>(
    name: M,
    args: ExternalParams<M>,
  ): Promise<MethodResult<M>> {
    const result = await tool(name, args);
    expect(result.resultType).toBe(version === modern ? "complete" : undefined);
    expect(result.isError ?? false).toBe(false);
    const [block] = content.parse(result.content);
    expect(JSON.parse(block.text)).toEqual(result.structuredContent);
    return externalResults[name].parse(result.structuredContent) as MethodResult<M>;
  }
  async function read<S extends ExternalParams<"trip.read">["select"]>(
    select: S,
    displayed?: ExternalParams<"trip.read">["displayed"],
  ): Promise<TripSelection<S>> {
    const result = await call("trip.read", { select, displayed });
    expect(result.kind).toBe(select.kind);
    return result as TripSelection<S>;
  }
  async function error(name: ExternalMethod, args: object, code: number) {
    const result = await tool(name, args);
    expect(result.resultType).toBe(version === modern ? "complete" : undefined);
    expect(result.isError, name).toBe(true);
    expect(result).not.toHaveProperty("structuredContent");
    const [block] = content.parse(result.content);
    const error = failure.parse(JSON.parse(block.text));
    expect(error.code, name).toBe(code);
    return error.data;
  }
  if (version === legacy) {
    const response = await request("initialize", {
      protocolVersion: legacy,
      capabilities: {},
      clientInfo: { name: "test-client", version: "1" },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      jsonrpc: "2.0",
      id: 1,
      result: { protocolVersion: legacy },
    });
    const id = response.headers.get("mcp-session-id");
    if (!id) throw new Error("Missing session ID");
    session = id;
    headers["Mcp-Session-Id"] = id;
    onTestFinished(async () => {
      const closed = await fetch(url, { method: "DELETE", headers });
      await closed.body?.cancel();
    });
    const initialized = await post("notifications/initialized", {});
    expect(initialized.status).toBe(202);
    expect(await initialized.text()).toBe("");
  }
  return { url, session, request, rpc, call, read, error };
}

export async function createTrip(
  origin: string,
  overrides: Partial<
    Pick<ExternalParams<"trip.create">, "startDate" | "endDate" | "title" | "timeZone">
  > = {},
) {
  const client = await connect(origin, modern);
  const result = await client.call("trip.create", {
    idempotencyKey: randomUUID(),
    startDate: "2027-11-07",
    endDate: "2027-11-09",
    destination: { placeId: "test-place" },
    timeZone: "America/New_York",
    ...overrides,
  });
  return result.id;
}

type Item = ExternalParams<"item.create">["item"];
export function note(overrides: Partial<Item> = {}): Item {
  return {
    id: randomUUID(),
    type: "note",
    title: "Meet at the station",
    details: "",
    dayId: "2027-11-07",
    startTime: null,
    durationMinutes: 30,
    place: null,
    reservation: null,
    lodging: null,
    transport: null,
    travelMode: "WALKING",
    ...overrides,
  };
}
