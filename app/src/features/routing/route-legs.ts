import { createGoogleRouteAdapter } from "~/features/google/route-adapter";
import type { TravelMode, TripLanguage } from "~/features/trip/model";
import {
  type ComputedRoute,
  type MapStop,
  type MotisRouteBatch,
  type MotisRouteResult,
  maximumMotisBatchSize,
  type RouteLeg,
  type RouteLegPlan,
  type RoutePoint,
} from "./model";
import { readMotisRoutes } from "./routes.functions";

export type { MapStop, MapTransport, RouteLeg, RouteLegPlan } from "./model";

const minimumFutureDepartureMs = 60_000;

export type RoutePair = {
  id: string;
  planId: string;
  from: MapStop;
  to: MapStop;
};

export function routeDepartureTime(
  travelMode: TravelMode,
  departureTime: string | undefined,
  now = Date.now(),
): Date | undefined {
  if ((travelMode !== "DRIVING" && travelMode !== "TRANSIT") || !departureTime) return undefined;
  const timestamp = Date.parse(departureTime);
  if (!Number.isFinite(timestamp) || timestamp < now + minimumFutureDepartureMs) return undefined;
  return new Date(timestamp);
}

export function routePairs(plans: RouteLegPlan[]): RoutePair[] {
  let index = 0;
  return plans.flatMap((plan) =>
    plan.stops.flatMap((to, stopIndex) => {
      const from = plan.stops[stopIndex - 1];
      if (!from || to.breakBefore || from.placeId === to.placeId) return [];
      const pair = { id: `route-${index}`, planId: plan.id, from, to };
      index += 1;
      return [pair];
    }),
  );
}

// Each trip view owns one provider cache, separate from its changing set of places.
// Item IDs, day colors and ordering belong to the individual callers.
type Batch = { controller: AbortController; readers: number };
type Calculation = {
  promise: Promise<ComputedRoute | null>;
  batch: Batch | null;
  expires: number;
};
type PendingRoute = { pair: RoutePair; finish: (route: ComputedRoute | null) => void };
export type RouteCache = Map<string, Calculation>;
const maximumCachedRoutes = 2_000;
const routeLifetimeMs = 5 * 60_000;

export function routeCalculationKey(from: MapStop, to: MapStop, now: number): string {
  return JSON.stringify([
    from.placeId,
    from.latitude,
    from.longitude,
    from.countryCode,
    to.placeId,
    to.latitude,
    to.longitude,
    to.countryCode,
    to.travelMode,
    routeDepartureTime(to.travelMode, from.departureTime, now)?.getTime(),
  ]);
}

export function routeRequestKey(
  pair: RoutePair,
  language: TripLanguage,
  allowMotis: boolean,
  now: number,
): string {
  return `${allowMotis}:${language}:${routeCalculationKey(pair.from, pair.to, now)}`;
}

export async function readRouteLegs(
  pairs: readonly RoutePair[],
  language: TripLanguage,
  allowMotis: boolean,
  cache: RouteCache,
  signal: AbortSignal,
): Promise<RouteLeg[]> {
  const now = Date.now();
  const batch: Batch = { controller: new AbortController(), readers: 0 };
  const subscriptions = new Set<Batch>();
  const work: PendingRoute[] = [];
  const legs = pairs.map((pair) => {
    const key = routeRequestKey(pair, language, allowMotis, now);
    let entry = cache.get(key);
    if (
      !entry ||
      (!entry.batch && entry.expires <= now) ||
      entry.batch?.controller.signal.aborted
    ) {
      const { promise, resolve } = Promise.withResolvers<ComputedRoute | null>();
      const pending: Calculation = { promise, batch, expires: now + routeLifetimeMs };
      cache.set(key, pending);
      work.push({
        pair,
        finish(route) {
          pending.batch = null;
          if (!route && cache.get(key) === pending) cache.delete(key);
          resolve(route);
        },
      });
      entry = pending;
    }
    if (entry.batch) subscriptions.add(entry.batch);
    return entry.promise.then((route) =>
      route ? readyLeg(pair, route) : emptyLeg(pair, "unavailable"),
    );
  });

  // Cancelling a comparison must not cancel the same request for the itinerary, or vice versa.
  for (const subscription of subscriptions) subscription.readers++;
  const release = () => {
    for (const subscription of subscriptions) {
      if (--subscription.readers === 0) subscription.controller.abort();
    }
  };
  signal.addEventListener("abort", release, { once: true });
  if (work.length) void calculateRoutes(work, language, allowMotis, batch.controller.signal);
  try {
    return await Promise.all(legs);
  } finally {
    if (!signal.aborted) {
      signal.removeEventListener("abort", release);
      release();
    }
    if (cache.size > maximumCachedRoutes) {
      for (const [key, entry] of cache) {
        if (!entry.batch) cache.delete(key);
        if (cache.size <= maximumCachedRoutes) break;
      }
    }
  }
}

async function calculateRoutes(
  work: PendingRoute[],
  language: TripLanguage,
  allowMotis: boolean,
  signal: AbortSignal,
) {
  const motis = allowMotis
    ? await readMotisLegs(
        work.map(({ pair }) => pair),
        signal,
      )
    : undefined;
  const fallback: PendingRoute[] = [];
  for (const request of work) {
    const result = motis?.get(request.pair.id);
    if (result?.state === "ready") request.finish(result);
    else fallback.push(request);
  }
  if (!fallback.length) return;
  const google = signal.aborted ? null : await createGoogleRouteAdapter(language).catch(() => null);
  // A comparison page can contain many legs. Bound simultaneous Google requests.
  let index = 0;
  async function compute() {
    while (index < fallback.length) {
      const next = fallback[index++];
      if (!next) break;
      const { from, to } = next.pair;
      if (!google || signal.aborted) {
        next.finish(null);
        continue;
      }
      try {
        next.finish(
          await google.compute(from, to, routeDepartureTime(to.travelMode, from.departureTime)),
        );
      } catch {
        next.finish(null);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(16, fallback.length) }, compute));
}

function readyLeg(pair: RoutePair, route: ComputedRoute): RouteLeg {
  const durationMinutes = Math.max(1, Math.round(route.durationMillis / 60_000));
  return {
    fromId: pair.from.id,
    toId: pair.to.id,
    from: routePoint(pair.from),
    to: routePoint(pair.to),
    mode: pair.to.travelMode,
    color: pair.to.color,
    durationMinutes,
    distanceMeters: route.distanceMeters,
    geometryQuality: route.geometryQuality,
    path: route.path,
    state: "ready",
  };
}

export function emptyLeg(pair: RoutePair, state: "updating" | "unavailable"): RouteLeg {
  return {
    fromId: pair.from.id,
    toId: pair.to.id,
    from: routePoint(pair.from),
    to: routePoint(pair.to),
    mode: pair.to.travelMode,
    color: pair.to.color,
    durationMinutes: null,
    distanceMeters: null,
    geometryQuality: "approximate",
    path: [],
    state,
  };
}

export async function readMotisLegs(pairs: readonly RoutePair[], signal: AbortSignal) {
  const results = new Map<string, MotisRouteResult>();
  let routes: MotisRouteBatch["routes"] = [];

  async function sendBatch() {
    const response = await readMotisRoutes({ data: { routes }, signal }).catch(() => null);
    if (!response) return;
    for (const result of response.routes) {
      if (result.state === "ready") results.set(result.id, result);
    }
  }

  for (const pair of pairs) {
    if (!isMotisPair(pair)) continue;
    if (routes.length === maximumMotisBatchSize) {
      await sendBatch();
      if (signal.aborted) return results;
      routes = [];
    }
    const { id, from, to } = pair;
    routes.push({ id, from: motisPoint(from), to: motisPoint(to), ...motisDeparture(from, to) });
  }
  if (routes.length > 0) await sendBatch();
  return results;
}

function isMotisPair(pair: RoutePair): boolean {
  return (
    pair.to.travelMode === "TRANSIT" &&
    pair.from.countryCode === "JP" &&
    pair.to.countryCode === "JP"
  );
}

function motisPoint(stop: MapStop): { latitude: number; longitude: number; countryCode: "JP" } {
  if (stop.countryCode !== "JP") throw new Error("MOTIS route is outside Japan");
  return { latitude: stop.latitude, longitude: stop.longitude, countryCode: "JP" };
}

function motisDeparture(from: MapStop, to: MapStop): { departureTime?: string } {
  const departure = routeDepartureTime(to.travelMode, from.departureTime);
  return departure ? { departureTime: departure.toISOString() } : {};
}

function routePoint(stop: MapStop): RoutePoint {
  return {
    placeId: stop.placeId,
    latitude: stop.latitude,
    longitude: stop.longitude,
  };
}
