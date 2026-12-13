import { randomUUID } from "node:crypto";
import { z } from "zod";
import appPackage from "../../../package.json" with { type: "json" };
import { type ExternalAccess, externalAccess } from "./access.server";
import {
  ExternalError,
  type ExternalMethod,
  externalMethods,
  externalResults,
  type TripChange,
  tripChangeSchema,
  tripIdSchema,
} from "./contract";
import { subscribeTripChanges } from "./events.server";
import { executeExternalMethod } from "./service.server";

const modernVersion = "2026-07-28";
const legacyVersion = "2025-11-25";
const resourceUri = "pacenotes://trip/changes";
const serverInfo = { name: appPackage.name, version: appPackage.version };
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
const responseHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex",
  "X-Content-Type-Options": "nosniff",
};

const streamHeaders = {
  ...responseHeaders,
  "Content-Type": "text/event-stream; charset=utf-8",
  "X-Accel-Buffering": "no",
};

type RpcId = string | number | null;
type RpcRequest = {
  jsonrpc: "2.0";
  id?: RpcId;
  method: string;
  params?: Record<string, unknown>;
};
type LegacySession = {
  id: string;
  credentialId: string | null;
  tripId: string | null;
  resources: Set<string>;
  closeStream?: () => void;
  expires: number;
  timer: NodeJS.Timeout;
};
const sessionLifetime = 30 * 60_000;
const legacySessions = new Map<string, LegacySession>();
const lastChanges = new Map<string, TripChange>();
const liveTripStreams = new Map<string, number>();

const toolDefinitions = (Object.keys(externalMethods) as ExternalMethod[]).map((name) => ({
  name,
  description: `${name} on a PaceNotes trip.`,
  inputSchema: z.toJSONSchema(externalMethods[name]),
  // Session-based clients require an object root even for the trip.read union.
  outputSchema: { type: "object", ...z.toJSONSchema(externalResults[name]) },
}));

const bootstrapTools = toolDefinitions.filter(
  ({ name }) => name === "trip.create" || name === "place.search",
);
const tripTools = toolDefinitions.filter(({ name }) => name !== "trip.create");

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

function resourceCapabilities(tripId: string | null) {
  return {
    tools: {},
    ...(tripId ? { resources: { subscribe: true, listChanged: false } } : {}),
  };
}

function decodeHeader(value: string | null): string | null {
  if (value === null) return null;
  if (!value.startsWith("=?base64?") || !value.endsWith("?=")) return value;
  const encoded = value.slice(9, -2);
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(encoded))
    return null;
  return Buffer.from(encoded, "base64").toString("utf8");
}

function sessionFor(
  request: Request,
  tripId: string | null,
  access: ExternalAccess | null,
): LegacySession | null {
  const key = request.headers.get("mcp-session-id");
  if (!key) return null;
  const session = legacySessions.get(key);
  if (!session) return null;
  const now = Date.now();
  if (session.expires <= now) {
    releaseSession(session);
    return null;
  }
  if (session.tripId !== tripId || session.credentialId !== (access?.id ?? null)) return null;
  session.expires = now + sessionLifetime;
  session.timer.refresh();
  return session;
}

function releaseSession(session: LegacySession) {
  legacySessions.delete(session.id);
  clearTimeout(session.timer);
  session.closeStream?.();
}

function makeSse(
  request: Request,
  tripId: string,
  access: ExternalAccess | null,
  notify: (change: TripChange, send: (message: unknown) => void) => void,
  initial?: unknown,
  session?: LegacySession,
): Promise<Response> {
  let sendMessage: (message: unknown) => void = () => {};
  return subscribeTripChanges(tripId, (rawChange) => {
    const change = tripChangeSchema.parse(rawChange);
    lastChanges.set(tripId, change);
    notify(change, sendMessage);
  }).then(async (unsubscribe) => {
    liveTripStreams.set(tripId, (liveTripStreams.get(tripId) ?? 0) + 1);
    const encoder = new TextEncoder();
    let closed = false;
    let unwatch: (() => void) | undefined;
    let keepAlive: ReturnType<typeof setInterval> | undefined;
    let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
    const close = () => {
      if (closed) return;
      closed = true;
      unwatch?.();
      if (keepAlive) clearInterval(keepAlive);
      request.signal.removeEventListener("abort", close);
      if (session?.closeStream === close) delete session.closeStream;
      const remaining = (liveTripStreams.get(tripId) ?? 1) - 1;
      if (remaining) liveTripStreams.set(tripId, remaining);
      else {
        liveTripStreams.delete(tripId);
        lastChanges.delete(tripId);
      }
      void unsubscribe().catch(() => {});
      try {
        controller?.close();
      } catch {
        /* A cancelled stream is already closed. */
      }
    };
    if (access) {
      try {
        unwatch = await access.watch(close);
      } catch (error) {
        close();
        throw error;
      }
      if (closed) {
        unwatch();
        return new Response(null, { status: 401, headers: responseHeaders });
      }
    }
    if (session) {
      // A DELETE or idle timeout can race the asynchronous listener setup.
      if (!legacySessions.has(session.id)) {
        close();
        return new Response(null, { status: 404, headers: responseHeaders });
      }
      session.closeStream?.();
      session.closeStream = close;
    }
    const stream = new ReadableStream<Uint8Array>({
      start(streamController) {
        controller = streamController;
        sendMessage = (message) => {
          if (!closed)
            streamController.enqueue(encoder.encode(`data: ${JSON.stringify(message)}\n\n`));
        };
        if (initial) sendMessage(initial);
        else streamController.enqueue(encoder.encode(": connected\n\n"));
        keepAlive = setInterval(() => {
          if (!closed) streamController.enqueue(encoder.encode(": keepalive\n\n"));
        }, 20_000);
        request.signal.addEventListener("abort", close, { once: true });
        if (request.signal.aborted) close();
      },
      cancel: close,
    });
    return new Response(stream, { headers: streamHeaders });
  });
}

async function dispatch(
  request: Request,
  body: RpcRequest,
  tripId: string | null,
  clientAddress: string,
  modern: boolean,
  access: ExternalAccess | null,
  session?: LegacySession,
): Promise<Response> {
  const id = body.id ?? null;
  const params = body.params ?? {};
  const tools = tripId ? tripTools : bootstrapTools;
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
          capabilities: resourceCapabilities(tripId),
          _meta: { "io.modelcontextprotocol/serverInfo": serverInfo },
        });
      case "initialize":
        if (modern) break;
        return success({
          protocolVersion: legacyVersion,
          capabilities: resourceCapabilities(tripId),
          serverInfo,
        });
      case "ping":
        if (modern) break;
        return success({});
      case "tools/list":
        return cacheable({ tools });
      case "tools/call": {
        const tool = tools.find(({ name }) => name === params.name);
        if (!tool) return rpcError(id, -32602, "Unknown tool name");
        const args = params.arguments;
        if (args !== undefined && (!args || typeof args !== "object" || Array.isArray(args))) {
          return rpcError(id, -32602, "Tool arguments must be an object");
        }
        const value = await executeExternalMethod(tool.name, args ?? {}, {
          tripId,
          credentialId: access?.id ?? null,
          clientAddress,
          baseUrl: access?.origin ?? new URL(request.url).origin,
        });
        return toolResult(value, false);
      }
      case "resources/list":
        return cacheable({
          resources: tripId
            ? [
                {
                  uri: resourceUri,
                  name: "Trip changes",
                  mimeType: "application/json",
                  description:
                    "Recent changed record IDs. Use trip.read to get the current saved state.",
                },
              ]
            : [],
        });
      case "resources/templates/list":
        return cacheable({ resourceTemplates: [] });
      case "resources/read": {
        if (!tripId || params.uri !== resourceUri)
          return rpcError(id, modern ? -32602 : -32002, "Resource not found", { uri: params.uri });
        const unsubscribeRead = await subscribeTripChanges(tripId, () => {});
        await unsubscribeRead();
        return cacheable({
          contents: [
            {
              uri: resourceUri,
              mimeType: "application/json",
              text: JSON.stringify({
                change: lastChanges.get(tripId) ?? null,
                readTool: "trip.read",
              }),
            },
          ],
        });
      }
      case "resources/subscribe":
      case "resources/unsubscribe":
        if (modern) break;
        if (!tripId || params.uri !== resourceUri || !session)
          return rpcError(id, -32002, "Resource not found", { uri: params.uri });
        if (body.method === "resources/subscribe") {
          // Check the trip before an idle notification stream is accepted.
          const unsubscribe = await subscribeTripChanges(tripId, () => {});
          await unsubscribe();
          session.resources.add(resourceUri);
        } else session.resources.delete(resourceUri);
        return success({});
      case "subscriptions/listen": {
        if (!modern || !tripId) break;
        const filter = subscriptionFilter.safeParse(params.notifications);
        if (!filter.success) return rpcError(id, -32602, "Invalid subscription filter");
        const subscribed = filter.data.resourceSubscriptions?.includes(resourceUri);
        const _meta = { "io.modelcontextprotocol/subscriptionId": id };
        const acknowledgement = {
          jsonrpc: "2.0",
          method: "notifications/subscriptions/acknowledged",
          params: {
            _meta,
            notifications: subscribed ? { resourceSubscriptions: [resourceUri] } : {},
          },
        };
        if (!subscribed) {
          // No matching notification can arrive. End the stream without opening the trip.
          const end = { jsonrpc: "2.0", id, result: { resultType: "complete", _meta } };
          return new Response(
            `data: ${JSON.stringify(acknowledgement)}\n\ndata: ${JSON.stringify(end)}\n\n`,
            { headers: streamHeaders },
          );
        }
        return await makeSse(
          request,
          tripId,
          access,
          (_change, send) =>
            send({
              jsonrpc: "2.0",
              method: "notifications/resources/updated",
              params: { uri: resourceUri, _meta },
            }),
          acknowledgement,
        );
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
  tripId: string | null,
  clientAddress: string,
  access: ExternalAccess | null,
): Promise<Response> {
  if (new URL(request.url).search) {
    return rpcError(null, -32600, "Query parameters are not accepted", undefined, 400);
  }

  if (request.method === "DELETE" || request.method === "GET") {
    const session = sessionFor(request, tripId, access);
    if (!session) return new Response(null, { status: 404, headers: responseHeaders });
    if (request.headers.get("mcp-protocol-version") === modernVersion) {
      return new Response(null, { status: 405, headers: responseHeaders });
    }
    if (request.method === "DELETE") {
      releaseSession(session);
      return new Response(null, { status: 204, headers: responseHeaders });
    }
    if (!tripId || !request.headers.get("accept")?.includes("text/event-stream")) {
      return new Response(null, { status: 405, headers: responseHeaders });
    }
    try {
      return await makeSse(
        request,
        tripId,
        access,
        (_change, send) => {
          if (session.resources.has(resourceUri)) {
            send({
              jsonrpc: "2.0",
              method: "notifications/resources/updated",
              params: { uri: resourceUri },
            });
          }
        },
        undefined,
        session,
      );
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
      const key = randomUUID();
      const session: LegacySession = {
        id: key,
        tripId,
        credentialId: access?.id ?? null,
        resources: new Set(),
        expires: Date.now() + sessionLifetime,
        timer: setTimeout(() => releaseSession(session), sessionLifetime).unref(),
      };
      legacySessions.set(key, session);
      const result = await dispatch(request, body, tripId, clientAddress, false, access, session);
      result.headers.set("Mcp-Session-Id", key);
      return result;
    }
    if (!request.headers.has("mcp-session-id")) {
      return rpcError(id, -32003, "MCP session is required", undefined, 400);
    }
    const session = sessionFor(request, tripId, access);
    if (!session) return rpcError(id, -32003, "MCP session is missing or expired", undefined, 404);
    if (body.id === undefined) return new Response(null, { status: 202, headers: responseHeaders });
    return dispatch(request, body, tripId, clientAddress, false, access, session);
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
  return dispatch(request, body, tripId, clientAddress, true, access);
}

/** Handle a single trip-scoped or public bootstrap Streamable HTTP endpoint. */
export async function handleMcpRequest(
  request: Request,
  tripId: string | null,
  clientAddress: string,
): Promise<Response> {
  if (
    process.env.PACENOTES_EXTERNAL_ENABLED !== "true" ||
    (tripId !== null && !tripIdSchema.safeParse(tripId).success)
  ) {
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
      : await handleMcpRequestInternal(request, tripId, clientAddress, access);
  if (origin !== null) {
    response.headers.set("Access-Control-Allow-Origin", origin);
    response.headers.set("Access-Control-Expose-Headers", "Mcp-Session-Id, WWW-Authenticate");
    response.headers.set("Vary", "Origin");
  }
  return response;
}
