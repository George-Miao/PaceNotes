import { randomUUID } from "node:crypto";
import type { ExternalAccess } from "./access.server";
import { type TripChange, tripChangeSchema, tripIdSchema } from "./contract";
import { subscribeTripChanges } from "./events.server";

const resourcePrefix = "pacenotes://trip/";
const resourceSuffix = "/changes";
export const changeTemplate = {
  uriTemplate: `${resourcePrefix}{tripId}${resourceSuffix}`,
  name: "Trip changes",
  mimeType: "application/json",
  description:
    "Recent changed IDs and flags. Use trip.read to refresh the snapshot and, when alternatives changed, read the alternatives selector too.",
};
export const maxSubscriptions = 32;

export const responseHeaders = {
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex",
  "X-Content-Type-Options": "nosniff",
};

export const streamHeaders = {
  ...responseHeaders,
  "Content-Type": "text/event-stream; charset=utf-8",
  "X-Accel-Buffering": "no",
};

export type LegacySession = {
  id: string;
  credentialId: string | null;
  trips: Set<string>;
  stream?: {
    add: (tripId: string) => Promise<void>;
    remove: (tripId: string) => void;
    close: () => void;
  };
  expires: number;
  timer: NodeJS.Timeout;
};
const sessionLifetime = 30 * 60_000;
const legacySessions = new Map<string, LegacySession>();
const liveTrips = new Map<string, { listeners: number; change: TripChange | null }>();

export function resourceUri(tripId: string) {
  return `${resourcePrefix}${tripId}${resourceSuffix}`;
}

export function resourceTrip(uri: unknown) {
  if (typeof uri !== "string" || !uri.startsWith(resourcePrefix) || !uri.endsWith(resourceSuffix))
    return null;
  const id = tripIdSchema.safeParse(uri.slice(resourcePrefix.length, -resourceSuffix.length));
  return id.success ? id.data : null;
}

async function checkAccess(tripId: string) {
  const stop = await subscribeTripChanges(tripId, () => {});
  await stop();
}

export async function readChange(tripId: string) {
  await checkAccess(tripId);
  return liveTrips.get(tripId)?.change ?? null;
}

export function createSession(access: ExternalAccess | null) {
  const key = randomUUID();
  const session: LegacySession = {
    id: key,
    credentialId: access?.id ?? null,
    trips: new Set(),
    expires: Date.now() + sessionLifetime,
    timer: setTimeout(() => releaseSession(session), sessionLifetime).unref(),
  };
  legacySessions.set(key, session);
  return session;
}

export function sessionFor(request: Request, access: ExternalAccess | null): LegacySession | null {
  const key = request.headers.get("mcp-session-id");
  if (!key) return null;
  const session = legacySessions.get(key);
  if (!session) return null;
  const now = Date.now();
  if (session.expires <= now) {
    releaseSession(session);
    return null;
  }
  if (session.credentialId !== (access?.id ?? null)) return null;
  session.expires = now + sessionLifetime;
  session.timer.refresh();
  return session;
}

export function releaseSession(session: LegacySession) {
  legacySessions.delete(session.id);
  clearTimeout(session.timer);
  session.stream?.close();
}

export function unsubscribe(session: LegacySession, tripId: string) {
  session.trips.delete(tripId);
  session.stream?.remove(tripId);
}

export async function subscribe(session: LegacySession, tripId: string): Promise<boolean> {
  if (!session.trips.has(tripId) && session.trips.size >= maxSubscriptions) return false;
  session.trips.add(tripId);
  try {
    if (session.stream) await session.stream.add(tripId);
    else await checkAccess(tripId);
    return true;
  } catch (error) {
    session.trips.delete(tripId);
    throw error;
  }
}

export async function makeSse(
  request: Request,
  access: ExternalAccess | null,
  source: LegacySession | { trips: Set<string>; acknowledgement: { params: { _meta: object } } },
): Promise<Response> {
  const { trips } = source;
  const session = "id" in source ? source : undefined;
  const acknowledgement = "acknowledgement" in source ? source.acknowledgement : undefined;
  const listeners = new Map<string, () => void>();
  const encoder = new TextEncoder();
  let closed = false;
  let unwatch: (() => void) | undefined;
  let keepAlive: ReturnType<typeof setInterval> | undefined;
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined;
  function send(message: object) {
    controller?.enqueue(encoder.encode(`data: ${JSON.stringify(message)}\n\n`));
  }
  async function add(tripId: string) {
    if (closed || listeners.has(tripId)) return;
    const unsubscribe = await subscribeTripChanges(tripId, (change) => {
      if (!controller || !listeners.has(tripId)) return;
      const live = liveTrips.get(tripId);
      if (live) live.change = tripChangeSchema.parse(change);
      send({
        jsonrpc: "2.0",
        method: "notifications/resources/updated",
        params: { uri: resourceUri(tripId), _meta: acknowledgement?.params._meta },
      });
    });
    // The client can unsubscribe, replace the GET stream or delete the session during setup.
    if (closed || !trips.has(tripId) || listeners.has(tripId)) return unsubscribe();
    const live = liveTrips.get(tripId) ?? { listeners: 0, change: null };
    live.listeners++;
    liveTrips.set(tripId, live);
    listeners.set(tripId, () => {
      if (--live.listeners === 0) liveTrips.delete(tripId);
      void unsubscribe().catch(() => {});
    });
  }
  function remove(tripId: string) {
    listeners.get(tripId)?.();
    listeners.delete(tripId);
  }
  function close() {
    if (closed) return;
    closed = true;
    unwatch?.();
    clearInterval(keepAlive);
    request.signal.removeEventListener("abort", close);
    if (session?.stream?.close === close) delete session.stream;
    for (const stop of listeners.values()) stop();
    listeners.clear();
    controller?.close();
    controller = undefined;
  }

  if (session) {
    session.stream?.close();
    session.stream = { add, remove, close };
  }
  request.signal.addEventListener("abort", close, { once: true });
  if (request.signal.aborted) close();
  try {
    for (const tripId of trips) await add(tripId);
    if (closed) return new Response(null, { status: 404, headers: responseHeaders });
    if (access) {
      unwatch = await access.watch(close);
      if (closed) {
        unwatch();
        return new Response(null, { status: 401, headers: responseHeaders });
      }
    }
    const stream = new ReadableStream<Uint8Array>({
      start(streamController) {
        controller = streamController;
        if (acknowledgement) send(acknowledgement);
        else streamController.enqueue(encoder.encode(": connected\n\n"));
        keepAlive = setInterval(() => {
          streamController.enqueue(encoder.encode(": keepalive\n\n"));
        }, 20_000);
      },
      cancel() {
        controller = undefined;
        close();
      },
    });
    return new Response(stream, { headers: streamHeaders });
  } catch (error) {
    close();
    throw error;
  }
}
