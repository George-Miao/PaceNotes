import { defineHandler } from "nitro";
import { createEventStream } from "nitro/h3";
import { externalAccess, selectedTrip } from "../../../../src/features/external/access.server";
import { ExternalError, tripChangeSchema } from "../../../../src/features/external/contract";
import { subscribeTripChanges } from "../../../../src/features/external/events.server";
import { externalEnabled, externalRpcError, invalidRpcRequest, jsonResponse } from "./transport";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, X-PaceNotes-Trip-Id",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

export default defineHandler(async (event) => {
  if (!externalEnabled()) return new Response("Not Found", { status: 404, headers: corsHeaders });
  if (event.req.method === "OPTIONS")
    return new Response(null, { status: 204, headers: corsHeaders });
  const access = await externalAccess(event.req.headers, corsHeaders);
  if (access instanceof Response) return access;
  if (event.req.method !== "GET") {
    return jsonResponse(invalidRpcRequest("GET is required"), 405, {
      ...corsHeaders,
      Allow: "GET, OPTIONS",
    });
  }
  if (event.url.search) {
    return jsonResponse(invalidRpcRequest("Query parameters are not accepted"), 400, corsHeaders);
  }

  let tripId: string | null;
  try {
    tripId = selectedTrip(event.req.headers, access);
  } catch (error) {
    return jsonResponse(externalRpcError(null, error), 403, corsHeaders);
  }
  if (tripId === null) {
    return jsonResponse(
      externalRpcError(null, new ExternalError("FORBIDDEN", "A trip bearer token is required")),
      403,
      corsHeaders,
    );
  }

  const stream = createEventStream(event);
  let closed = false;
  let unwatch: (() => void) | undefined;
  let unsubscribe: (() => Promise<void>) | null = null;
  const releaseSubscription = async () => {
    const release = unsubscribe;
    unsubscribe = null;
    if (release) await release();
  };
  const onAbort = () => {
    void stream.close();
    closed = true;
  };
  event.req.signal.addEventListener("abort", onAbort, { once: true });
  stream.onClosed(() => {
    closed = true;
    unwatch?.();
    event.req.signal.removeEventListener("abort", onAbort);
    void releaseSubscription().catch(() => {});
  });
  if (event.req.signal.aborted) onAbort();

  try {
    if (access) {
      unwatch = await access.watch(onAbort);
      if (closed) {
        unwatch();
        return new Response(null, { status: 401, headers: corsHeaders });
      }
    }
    unsubscribe = await subscribeTripChanges(tripId, (change) => {
      if (closed) return;
      const parsed = tripChangeSchema.safeParse(change);
      if (!parsed.success) {
        void stream.close();
        return;
      }
      void stream.push({ event: "trip.changed", data: JSON.stringify(parsed.data) }).catch(() => {
        void stream.close();
      });
    });
  } catch (error) {
    void stream.close();
    const status =
      error instanceof ExternalError
        ? error.code === "NOT_FOUND"
          ? 404
          : error.code === "FORBIDDEN"
            ? 403
            : 400
        : 500;
    return jsonResponse(externalRpcError(null, error), status, corsHeaders);
  }
  if (closed) {
    await releaseSubscription().catch(() => {});
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  event.res.headers.set("Access-Control-Allow-Origin", "*");
  event.res.headers.set("Referrer-Policy", "no-referrer");
  event.res.headers.set("X-Content-Type-Options", "nosniff");
  void stream.pushComment("connected").catch(onAbort);
  const heartbeat = setInterval(() => {
    void stream.pushComment("keepalive").catch(() => {
      void stream.close();
    });
  }, 20_000);
  stream.onClosed(() => clearInterval(heartbeat));
  return stream.send();
});
