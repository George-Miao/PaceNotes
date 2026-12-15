import { z } from "zod";
import type { ComputedRoute } from "../routing/model";
import type { TripLanguage } from "../trip/model";
import { googleQueue, reserveGoogleRequest } from "./budget.server";
import { googleCache } from "./cache.server";
import type { PlannerLeg } from "./planner-model";

type Result = ComputedRoute | null;
type Pending = { leg: PlannerLeg; finish: (route: Result) => void };

const maxLegs = 11; // Ten intermediate stops stay in the lower-priced waypoint tier.
const capacity = 1024;
const queue = googleQueue();
const modes = { DRIVING: "DRIVE", WALKING: "WALK", TRANSIT: "TRANSIT" };
const cacheable = (route: Result) => route !== null && route.path.length <= 1024;
const staticRoutes = googleCache<Result>(capacity, 86_400_000, cacheable);
const liveRoutes = googleCache<Result>(capacity, 5 * 60_000, cacheable);
const pending = new Map<string, Promise<Result>>();

const routes = z.object({
  routes: z.tuple([z.object({ legs: z.array(z.unknown()).max(maxLegs) })]),
});
const routeLeg = z.object({
  duration: z.string().regex(/^\d{1,12}(?:\.\d{1,9})?s$/),
  distanceMeters: z.number().int().nonnegative().optional(),
  polyline: z.object({
    geoJsonLinestring: z.object({
      type: z.literal("LineString"),
      coordinates: z
        .array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]))
        .min(2)
        .max(4096),
    }),
  }),
});

function computedRoute(value: unknown): Result {
  const parsed = routeLeg.safeParse(value);
  if (!parsed.success) return null;
  const { duration, distanceMeters, polyline } = parsed.data;
  return {
    durationMillis: Math.round(Number(duration.slice(0, -1)) * 1000),
    distanceMeters: distanceMeters ?? null,
    geometryQuality: "detailed",
    path: polyline.geoJsonLinestring.coordinates.map(([lng, lat]) => ({ lat, lng, altitude: 0 })),
  };
}

async function readRoutes(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 1024 * 1024) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return JSON.parse(text + decoder.decode());
}

async function computeGroup(
  key: string,
  tripId: string,
  language: TripLanguage,
  group: Pending[],
  signal: AbortSignal,
) {
  const first = group[0]?.leg;
  const last = group.at(-1)?.leg;
  if (!first || !last || signal.aborted || !reserveGoogleRequest(tripId)) return null;
  const response = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
    method: "POST",
    redirect: "error",
    signal,
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": key,
      "X-Goog-FieldMask":
        "routes.legs.duration,routes.legs.distanceMeters,routes.legs.polyline.geoJsonLinestring",
    },
    body: JSON.stringify({
      origin: { placeId: first.from },
      destination: { placeId: last.to },
      ...(group.length > 1 && {
        intermediates: group.slice(1).map(({ leg }) => ({ placeId: leg.from })),
      }),
      travelMode: modes[first.mode],
      languageCode: language,
      departureTime: first.departureTime,
      ...(first.departureTime &&
        first.mode === "DRIVING" && { routingPreference: "TRAFFIC_AWARE" }),
      polylineQuality: "OVERVIEW",
      polylineEncoding: "GEO_JSON_LINESTRING",
    }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return null;
  }
  const legs = routes.parse(await readRoutes(response)).routes[0].legs;
  // A missing position makes every subsequent leg ambiguous. Otherwise isolate bad data per leg.
  return legs.length === group.length ? legs.map(computedRoute) : null;
}

export async function plannerRoutes(
  key: string,
  tripId: string,
  language: TripLanguage,
  input: readonly PlannerLeg[],
): Promise<(ComputedRoute | null)[]> {
  const groups: Pending[][] = [];
  const results = input.map((leg) => {
    const live = leg.mode === "TRANSIT" || !!leg.departureTime;
    const cache = live ? liveRoutes : staticRoutes;
    const id = JSON.stringify([language, leg.from, leg.to, leg.mode, leg.departureTime]);
    // The cache reserves each miss synchronously, before any group is dispatched.
    return cache(
      key,
      id,
      () => {
        if (pending.size >= capacity) return Promise.resolve(null);
        const { promise, resolve } = Promise.withResolvers<Result>();
        const request = { leg, finish: resolve };
        const group = groups.at(-1);
        const previous = group?.at(-1)?.leg;
        if (
          !live &&
          group &&
          group.length < maxLegs &&
          previous?.to === leg.from &&
          previous.mode === leg.mode &&
          !previous.departureTime
        )
          group.push(request);
        else groups.push([request]);
        return promise;
      },
      pending,
    );
  });

  if (groups.length) {
    const signal = AbortSignal.timeout(8_000);
    for (const group of groups) {
      // Provider errors can contain credentials or location data. Only return missing legs.
      void queue(signal, () => computeGroup(key, tripId, language, group, signal))
        .catch(() => null)
        .then((routes) => {
          for (const [index, request] of group.entries()) request.finish(routes?.[index] ?? null);
        });
    }
  }
  return Promise.all(results);
}
