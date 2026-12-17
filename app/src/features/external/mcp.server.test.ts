import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hasGohanAccess } from "../gohan/connection.server";
import { externalAccess } from "./access.server";
import { subscribeTripChanges } from "./events.server";
import { handleMcpRequest } from "./mcp.server";

vi.mock("../gohan/connection.server", () => ({ hasGohanAccess: vi.fn() }));
vi.mock("./access.server", () => ({ externalAccess: vi.fn(async () => null) }));
vi.mock("./events.server", () => ({ subscribeTripChanges: vi.fn() }));
vi.mock("./service.server", () => ({
  executeExternalMethod: () => {
    throw new Error("Unexpected tool call");
  },
}));

const trip = "known-trip-0123456789";
const uri = `pacenotes://trip/${trip}/changes`;
const protocolVersion = "2025-11-25";
const minute = 60_000;

beforeEach(() => {
  vi.stubEnv("PACENOTES_EXTERNAL_ENABLED", "true");
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

function request(method: string, session?: string) {
  const http = method === "GET" || method === "DELETE";
  return handleMcpRequest(
    new Request("https://planner.example/mcp", {
      method: http ? method : "POST",
      headers: {
        "Mcp-Protocol-Version": protocolVersion,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(session ? { "Mcp-Session-Id": session } : {}),
      },
      ...(http
        ? {}
        : {
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method,
              params: method === "initialize" ? { protocolVersion } : { uri },
            }),
          }),
    }),
    "127.0.0.1",
  );
}

async function initialize() {
  const response = await request("initialize");
  const id = response.headers.get("Mcp-Session-Id");
  if (!id) throw new Error("Missing MCP session");
  return id;
}

async function subscribedSession() {
  const id = await initialize();
  vi.mocked(subscribeTripChanges).mockResolvedValueOnce(async () => {});
  expect(await (await request("resources/subscribe", id)).json()).toMatchObject({ result: {} });
  return id;
}

async function modernRequest(method: string) {
  const version = "2026-07-28";
  const response = await handleMcpRequest(
    new Request("https://planner.example/mcp", {
      method: "POST",
      headers: {
        "Mcp-Protocol-Version": version,
        "Mcp-Method": method,
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(method === "resources/read" ? { "Mcp-Name": uri } : {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method,
        params: {
          ...(method === "resources/read" ? { uri } : {}),
          _meta: {
            "io.modelcontextprotocol/protocolVersion": version,
            "io.modelcontextprotocol/clientCapabilities": {},
          },
        },
      }),
    }),
    "127.0.0.1",
  );
  expect(response.status).toBe(200);
  return response.json();
}

it("publishes creation and editing tools in one private catalog", async () => {
  const { result } = await modernRequest("tools/list");
  expect(result).toMatchObject({ resultType: "complete", ttlMs: 0, cacheScope: "private" });
  expect(result.tools.map(({ name }: { name: string }) => name)).toEqual(
    expect.arrayContaining([
      "trip.create",
      "place.search",
      "trip.read",
      "item.create",
      "alternatives.update",
    ]),
  );
});

it("publishes only the Gohan tools currently authorized for this credential", async () => {
  const names = async () => {
    const { result } = await modernRequest("tools/list");
    return result.tools
      .map(({ name }: { name: string }) => name)
      .filter((name: string) => name.startsWith("gohan."));
  };
  expect(await names()).toEqual([]);
  expect(hasGohanAccess).not.toHaveBeenCalled();
  vi.mocked(externalAccess).mockResolvedValue({
    id: "personal-key",
    origin: "https://planner.example",
    watch: async () => () => {},
  });
  vi.mocked(hasGohanAccess).mockResolvedValue(true);
  expect(await names()).toEqual([
    "gohan.search",
    "gohan.nearItem",
    "gohan.get",
    "gohan.add",
    "gohan.setWanted",
  ]);
  vi.mocked(hasGohanAccess).mockResolvedValue(false);
  expect(await names()).toEqual([]);
});

it("does not expose the MCP endpoint when external access is off", async () => {
  vi.stubEnv("PACENOTES_EXTERNAL_ENABLED", "false");
  expect((await request("initialize")).status).toBe(404);
});

it.each(["server/discover", "resources/list", "resources/templates/list", "resources/read"])(
  "makes %s private and immediately stale",
  async (method) => {
    vi.mocked(subscribeTripChanges).mockResolvedValue(async () => {});
    const { result } = await modernRequest(method);
    expect(result).toMatchObject({ resultType: "complete", ttlMs: 0, cacheScope: "private" });
  },
);

it("keeps session-based tool discovery in the 2025 format", async () => {
  const session = await initialize();
  const { result } = await (await request("tools/list", session)).json();
  expect(result).toEqual({
    tools: expect.arrayContaining([
      expect.objectContaining({
        name: "trip.read",
        outputSchema: expect.objectContaining({ type: "object" }),
      }),
    ]),
  });
  await request("DELETE", session);
});

it("closes an idle stream without another lookup, 30 minutes after the last valid request", async () => {
  const session = await subscribedSession();
  const unsubscribe = vi.fn(async () => {});
  vi.mocked(subscribeTripChanges).mockResolvedValue(unsubscribe);
  const stream = await request("GET", session);
  expect(stream.status).toBe(200);
  const ended = stream.text();
  await vi.advanceTimersByTimeAsync(20 * minute);
  expect((await request("resources/list", session)).status).toBe(200);
  await vi.advanceTimersByTimeAsync(30 * minute - 1);
  expect(unsubscribe).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(unsubscribe).toHaveBeenCalledOnce();
  await expect(ended).resolves.toContain(": connected");
  expect((await request("resources/list", session)).status).toBe(404);
});

it("does not attach a pending stream after the host deletes its session", async () => {
  const session = await subscribedSession();
  const started = Promise.withResolvers<void>();
  const pending = Promise.withResolvers<() => Promise<void>>();
  vi.mocked(subscribeTripChanges).mockImplementationOnce(() => {
    started.resolve();
    return pending.promise;
  });
  const stream = request("GET", session);
  await started.promise;
  expect((await request("DELETE", session)).status).toBe(204);
  const unsubscribe = vi.fn(async () => {});
  pending.resolve(unsubscribe);
  expect((await stream).status).toBe(404);
  expect(unsubscribe).toHaveBeenCalledOnce();
});
