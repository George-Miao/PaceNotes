import { z } from "zod";
import appPackage from "../../../package.json" with { type: "json" };
import { hasGohanAccess } from "../gohan/connection.server";
import { type ExternalAccess, externalAccess } from "./access.server";
import {
  ExternalError,
  type ExternalMethod,
  externalMethods,
  externalResults,
  isGohanMethod,
  requiresTrip,
  tripIdSchema,
} from "./contract";
import {
  changeTemplate,
  createSession,
  type LegacySession,
  makeSse,
  maxSubscriptions,
  readChange,
  releaseSession,
  resourceTrip,
  resourceUri,
  responseHeaders,
  sessionFor,
  streamHeaders,
  subscribe,
  unsubscribe,
} from "./mcp-subscriptions.server";
import { executeExternalMethod } from "./service.server";

const modernVersion = "2026-07-28";
const legacyVersion = "2025-11-25";
const capabilities = { tools: {}, resources: { subscribe: true, listChanged: false } };

const serverInfo = {
  name: appPackage.name,
  version: appPackage.version,
  description:
    "Plan shared trips with daily itineraries, alternative routes, expenses and repayments.",
};
const instructions = `Use the ID from /trips/<id> or trip.create. Trips cannot be listed. Keep trip links private. Before changing an existing plan, call trip.read with select: {kind: "snapshot"}.

Reuse known Google Place IDs or find them with place.search. When creating or editing an entry linked to a Google place, leave the title blank so PaceNotes shows the place name in the trip language or, by default, each viewer's language. Send title: "" on creation. On edits, omit title to keep it or set it to "" to restore automatic naming. Use a custom name only when needed, for example when Google has no name in the user's requested language. Preserve intentional names on unrelated edits.

Schedule in the trip's time zone and allow time between stops. Set travelMode on the destination for ordinary travel. Use transport entries for specific services such as a booked flight. Put unscheduled stops in the inbox. Use alternatives for competing plans and displayed to preview them without changing the selected route. Keep booking references in reservation fields, not itinerary or option notes, which may be public.

Pass the latest version of the record being edited as expected. On a version conflict, read again and reconcile other edits before retrying. If a create request times out, retry with the same idempotencyKey and identical arguments. For paged reads, pass nextCursor as cursor with the same filters.

Check the trip currency and tripmates before recording purchases or repayments. If Gohan tools are available, use gohan.nearItem with wanted:true to find wishlist restaurants near a stop. Adding a stop to the itinerary does not require publishing it on Gohan.`;
const supportedVersions = [modernVersion, legacyVersion];
const requestMeta = z.object({
  "io.modelcontextprotocol/protocolVersion": z.string(),
  "io.modelcontextprotocol/clientCapabilities": z.object({}),
  "io.modelcontextprotocol/clientInfo": z
    .object({ name: z.string(), version: z.string() })
    .optional(),
});
const subscriptionFilter = z.object({
  toolsListChanged: z.boolean().optional(),
  promptsListChanged: z.boolean().optional(),
  resourcesListChanged: z.boolean().optional(),
  resourceSubscriptions: z.array(z.string()).optional(),
});
const errorCodes = {
  INVALID_PARAMS: -32602,
  FORBIDDEN: -32003,
  NOT_FOUND: -32004,
  CONFLICT: -32009,
  RATE_LIMIT: -32029,
  PROVIDER_UNAVAILABLE: -32052,
} as const;

type RpcId = string | number | null;
type RpcRequest = {
  jsonrpc: "2.0";
  id?: RpcId;
  method: string;
  params?: Record<string, unknown>;
};

const tripArgument = tripIdSchema.describe("The ID from the trip link or the id from trip.create.");
const tools = (Object.keys(externalMethods) as ExternalMethod[]).map((name) => ({
  name,
  description: externalMethods[name].description,
  inputSchema: z.toJSONSchema(
    requiresTrip(name)
      ? externalMethods[name].extend({ tripId: tripArgument })
      : externalMethods[name],
  ),
  // Session-based clients require an object root even for the trip.read union.
  outputSchema: { type: "object", ...z.toJSONSchema(externalResults[name]) },
}));
const toolsWithoutGohan = tools.filter(({ name }) => !isGohanMethod(name));

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...responseHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

async function readBoundedBody(request: Request): Promise<string> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      bytes += value.byteLength;
      if (bytes > 1_048_576) throw new RangeError("Request is too large");
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function rpcError(
  id: RpcId,
  code: number,
  message: string,
  data?: unknown,
  status = 200,
): Response {
  return json(
    { jsonrpc: "2.0", id, error: { code, message, ...(data === undefined ? {} : { data }) } },
    status,
  );
}

function externalError(id: RpcId, error: unknown): Response {
  if (error instanceof ExternalError) {
    return rpcError(id, errorCodes[error.code], error.message, error.data);
  }
  return rpcError(id, -32603, "Internal error");
}

function decodeHeader(value: string | null): string | null {
  if (value === null) return null;
  if (!value.startsWith("=?base64?") || !value.endsWith("?=")) return value;
  const encoded = value.slice(9, -2);
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded))
    return null;
  return Buffer.from(encoded, "base64").toString("utf8");
}

async function dispatch(
  request: Request,
  body: RpcRequest,
  clientAddress: string,
  modern: boolean,
  access: ExternalAccess | null,
  session?: LegacySession,
): Promise<Response> {
  const id = body.id ?? null;
  const params = body.params ?? {};
  const success = (result: object) => json({ jsonrpc: "2.0", id, result });
  const toolResult = (value: unknown, isError: boolean) =>
    success({
      ...(modern ? { resultType: "complete" } : {}),
      content: [{ type: "text", text: JSON.stringify(value) }],
      ...(isError ? { isError: true } : { structuredContent: value }),
    });
  const cacheable = (result: object) =>
    success(
      modern ? { resultType: "complete", ttlMs: 0, cacheScope: "private", ...result } : result,
    );
  try {
    switch (body.method) {
      case "server/discover":
        if (!modern) break;
        return cacheable({
          supportedVersions,
          capabilities,
          instructions,
          _meta: { "io.modelcontextprotocol/serverInfo": serverInfo },
        });
      case "initialize":
        if (modern) break;
        return success({
          protocolVersion: legacyVersion,
          capabilities,
          instructions,
          serverInfo,
        });
      case "ping":
        if (modern) break;
        return success({});
      case "tools/list": {
        if (!access || !(await hasGohanAccess(access.id)))
          return cacheable({ tools: toolsWithoutGohan });
        return cacheable({ tools });
      }
      case "tools/call": {
        const tool = tools.find(({ name }) => name === params.name);
        if (!tool) return rpcError(id, -32602, "Unknown tool name");
        const args = params.arguments === undefined ? {} : params.arguments;
        if (!args || typeof args !== "object" || Array.isArray(args)) {
          return rpcError(id, -32602, "Tool arguments must be an object");
        }
        let tripId: string | null = null;
        if (requiresTrip(tool.name)) {
          const parsed = tripIdSchema.safeParse("tripId" in args ? args.tripId : undefined);
          if (!parsed.success)
            throw new ExternalError("INVALID_PARAMS", "A valid tripId is required");
          tripId = parsed.data;
          // The shared method schemas take the trip ID in the context, not the input.
          Reflect.deleteProperty(args, "tripId");
        } else if ("tripId" in args) {
          throw new ExternalError("INVALID_PARAMS", "This tool does not accept a tripId");
        }
        const value = await executeExternalMethod(tool.name, args, {
          tripId,
          credentialId: access?.id ?? null,
          clientAddress,
          baseUrl: access?.origin ?? new URL(request.url).origin,
        });
        return toolResult(value, false);
      }
      case "resources/list":
        return cacheable({ resources: [] });
      case "resources/templates/list":
        return cacheable({ resourceTemplates: [changeTemplate] });
      case "resources/read": {
        const tripId = resourceTrip(params.uri);
        if (!tripId)
          return rpcError(id, modern ? -32602 : -32002, "Resource not found", { uri: params.uri });
        const change = await readChange(tripId);
        return cacheable({
          contents: [
            {
              uri: params.uri,
              mimeType: "application/json",
              text: JSON.stringify({
                change,
                readTool: "trip.read",
              }),
            },
          ],
        });
      }
      case "resources/subscribe":
      case "resources/unsubscribe": {
        if (modern) break;
        const tripId = resourceTrip(params.uri);
        if (!tripId || !session)
          return rpcError(id, -32002, "Resource not found", { uri: params.uri });
        if (body.method === "resources/unsubscribe") {
          unsubscribe(session, tripId);
        } else if (!(await subscribe(session, tripId))) {
          return rpcError(id, -32602, "Too many trip subscriptions");
        }
        return success({});
      }
      case "subscriptions/listen": {
        if (!modern) break;
        const filter = subscriptionFilter.safeParse(params.notifications);
        if (!filter.success) return rpcError(id, -32602, "Invalid subscription filter");
        const trips = new Set<string>();
        for (const uri of filter.data.resourceSubscriptions ?? []) {
          const tripId = resourceTrip(uri);
          if (tripId) trips.add(tripId);
          if (trips.size > maxSubscriptions)
            return rpcError(id, -32602, "Too many trip subscriptions");
        }
        const _meta = { "io.modelcontextprotocol/subscriptionId": id };
        const acknowledgement = {
          jsonrpc: "2.0",
          method: "notifications/subscriptions/acknowledged",
          params: {
            _meta,
            notifications: trips.size
              ? { resourceSubscriptions: Array.from(trips, resourceUri) }
              : {},
          },
        };
        if (!trips.size) {
          // No matching notification can arrive. End the stream without opening the trip.
          const end = { jsonrpc: "2.0", id, result: { resultType: "complete", _meta } };
          return new Response(
            `data: ${JSON.stringify(acknowledgement)}\n\ndata: ${JSON.stringify(end)}\n\n`,
            { headers: streamHeaders },
          );
        }
        return await makeSse(request, access, { trips, acknowledgement });
      }
    }
    return rpcError(id, -32601, "Method not found", undefined, modern ? 404 : 200);
  } catch (error) {
    if (body.method === "tools/call" && error instanceof ExternalError) {
      // Only successful calls match the tool's outputSchema.
      return toolResult(
        { code: errorCodes[error.code], message: error.message, data: error.data },
        true,
      );
    }
    return externalError(id, error);
  }
}

async function handleMcpRequestInternal(
  request: Request,
  clientAddress: string,
  access: ExternalAccess | null,
): Promise<Response> {
  if (new URL(request.url).search) {
    return rpcError(null, -32600, "Query parameters are not accepted", undefined, 400);
  }

  if (request.method === "DELETE" || request.method === "GET") {
    const session = sessionFor(request, access);
    if (!session) return new Response(null, { status: 404, headers: responseHeaders });
    if (request.headers.get("mcp-protocol-version") === modernVersion) {
      return new Response(null, { status: 405, headers: responseHeaders });
    }
    if (request.method === "DELETE") {
      releaseSession(session);
      return new Response(null, { status: 204, headers: responseHeaders });
    }
    if (!request.headers.get("accept")?.includes("text/event-stream")) {
      return new Response(null, { status: 405, headers: responseHeaders });
    }
    try {
      return await makeSse(request, access, session);
    } catch (error) {
      return externalError(null, error);
    }
  }
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: responseHeaders });
  if (
    !/^application\/json(?:\s*;\s*charset=utf-8)?\s*$/i.test(
      request.headers.get("content-type") ?? "",
    )
  ) {
    return rpcError(null, -32600, "JSON content type is required", undefined, 415);
  }
  if (
    !request.headers.get("accept")?.includes("application/json") ||
    !request.headers.get("accept")?.includes("text/event-stream")
  ) {
    return rpcError(null, -32600, "Accept must include JSON and event stream", undefined, 406);
  }
  let body: RpcRequest;
  const length = request.headers.get("content-length");
  if (length !== null && Number(length) > 1_048_576) {
    return rpcError(null, -32600, "Request is too large", undefined, 413);
  }
  try {
    body = JSON.parse(await readBoundedBody(request));
  } catch (error) {
    return error instanceof RangeError
      ? rpcError(null, -32600, "Request is too large", undefined, 413)
      : rpcError(null, -32700, "Invalid JSON", undefined, 400);
  }
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    body.jsonrpc !== "2.0" ||
    typeof body.method !== "string" ||
    (body.id !== undefined && !(typeof body.id === "string" || typeof body.id === "number")) ||
    (body.params !== undefined &&
      (body.params === null || typeof body.params !== "object" || Array.isArray(body.params)))
  ) {
    return rpcError(null, -32600, "Invalid JSON-RPC request", undefined, 400);
  }
  const id = body.id ?? null;
  const version = request.headers.get("mcp-protocol-version");
  const legacy =
    version === legacyVersion || (body.method === "initialize" && version !== modernVersion);
  if (legacy) {
    if (version !== null && version !== legacyVersion) {
      return rpcError(
        id,
        -32022,
        "Unsupported protocol version",
        { supported: supportedVersions, requested: version },
        400,
      );
    }
    if (body.method === "initialize") {
      if (body.params?.protocolVersion !== legacyVersion) {
        return rpcError(
          id,
          -32022,
          "Unsupported protocol version",
          { supported: supportedVersions, requested: String(body.params?.protocolVersion ?? "") },
          400,
        );
      }
      const session = createSession(access);
      const result = await dispatch(request, body, clientAddress, false, access, session);
      result.headers.set("Mcp-Session-Id", session.id);
      return result;
    }
    if (!request.headers.has("mcp-session-id")) {
      return rpcError(id, -32003, "MCP session is required", undefined, 400);
    }
    const session = sessionFor(request, access);
    if (!session) return rpcError(id, -32003, "MCP session is missing or expired", undefined, 404);
    if (body.id === undefined) return new Response(null, { status: 202, headers: responseHeaders });
    return dispatch(request, body, clientAddress, false, access, session);
  }
  if (version === null) {
    return rpcError(id, -32020, "MCP-Protocol-Version header is required", undefined, 400);
  }
  if (version !== modernVersion) {
    return rpcError(
      id,
      -32022,
      "Unsupported protocol version",
      { supported: supportedVersions, requested: version },
      400,
    );
  }
  const metadata = requestMeta.safeParse(body.params?._meta);
  if (!metadata.success)
    return rpcError(id, -32602, "Invalid MCP request metadata", undefined, 400);
  if (
    metadata.data["io.modelcontextprotocol/protocolVersion"] !== version ||
    request.headers.get("mcp-method") !== body.method ||
    ((body.method === "tools/call" || body.method === "resources/read") &&
      decodeHeader(request.headers.get("mcp-name")) !==
        (body.method === "tools/call" ? body.params?.name : body.params?.uri))
  ) {
    return rpcError(
      id,
      -32020,
      "MCP request headers or metadata do not match the request",
      undefined,
      400,
    );
  }
  if (body.id === undefined) return new Response(null, { status: 202, headers: responseHeaders });
  return dispatch(request, body, clientAddress, true, access);
}

export async function handleMcpRequest(request: Request, clientAddress: string): Promise<Response> {
  if (process.env.PACENOTES_EXTERNAL_ENABLED !== "true") {
    return new Response(null, { status: 404, headers: responseHeaders });
  }
  const origin = request.headers.get("origin");
  const origins = (process.env.PACENOTES_EXTERNAL_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (origin !== null && (origin === "null" || !origins.includes(origin))) {
    return new Response(null, { status: 403, headers: responseHeaders });
  }
  if (request.method === "OPTIONS") {
    if (origin === null) return new Response(null, { status: 405, headers: responseHeaders });
    return new Response(null, {
      status: 204,
      headers: {
        ...responseHeaders,
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
        "Access-Control-Allow-Headers":
          "Authorization, Content-Type, Accept, MCP-Protocol-Version, Mcp-Method, Mcp-Name, Mcp-Session-Id",
        "Access-Control-Max-Age": "600",
        Vary: "Origin",
      },
    });
  }
  const access = await externalAccess(request.headers, responseHeaders);
  const response =
    access instanceof Response
      ? access
      : await handleMcpRequestInternal(request, clientAddress, access);
  if (origin !== null) {
    response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Access-Control-Expose-Headers", "Mcp-Session-Id, WWW-Authenticate");
    response.headers.set("Vary", "Origin");
  }
  return response;
}
