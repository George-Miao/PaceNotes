import { readPlannerRoutes } from "~/features/google/planner.functions";
import { createGoogleRouteAdapter, type GoogleRouteAdapter } from "~/features/google/route-adapter";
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
import { selectMotisRoute } from "./motis-itinerary";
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
  route?: ComputedRoute;
  batch: Batch | null;
  expires: number;
};
type PendingRoute = { pair: RoutePair; finish: (route: ComputedRoute | null) => void };
export type RouteCache = Map<string, Calculation>;
const maximumCachedRoutes = 2_000;
const liveRouteLifetimeMs = 5 * 60_000;
const staticRouteLifetimeMs = 24 * 60 * 60_000;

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

// An inactive overlay may reuse geometry, but must never start or prolong a request.
export function cachedRouteLeg(
  pair: RoutePair,
  language: TripLanguage,
  allowMotis: boolean,
  cache: RouteCache,
  now: number,
): RouteLeg {
  const entry = cache.get(routeRequestKey(pair, language, allowMotis, now));
  return entry?.route && entry.expires > now
    ? readyLeg(pair, entry.route)
    : emptyLeg(pair, "unavailable");
}

export async function readRouteLegs(
  pairs: readonly RoutePair[],
  language: TripLanguage,
  allowMotis: boolean,
  cache: RouteCache,
  signal: AbortSignal,
  tripId?: string,
): Promise<RouteLeg[]> {
  if (signal.aborted) return pairs.map((pair) => emptyLeg(pair, "unavailable"));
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
      const live =
        pair.to.travelMode === "TRANSIT" ||
        routeDepartureTime(pair.to.travelMode, pair.from.departureTime, now) !== undefined;
      const pending: Calculation = {
        promise,
        batch,
        expires: now + (live ? liveRouteLifetimeMs : staticRouteLifetimeMs),
      };
      cache.set(key, pending);
      work.push({
        pair,
        finish(route) {
          pending.batch = null;
          if (route) pending.route = route;
          else if (cache.get(key) === pending) cache.delete(key);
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
  if (work.length)
    void calculateRoutes(work, language, allowMotis, cache, batch.controller.signal, tripId);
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
  cache: RouteCache,
  signal: AbortSignal,
  tripId: string | undefined,
) {
  const now = Date.now();
  const motis = allowMotis
    ? await readMotisLegs(
        work.map(({ pair }) => pair),
        signal,
      )
    : undefined;
  let fallback = work;
  if (motis?.size) {
    const resolved = await Promise.all(
      work.map(({ pair }) => {
        const result = motis.get(pair.id);
        if (result?.state !== "ready") return null;
        const departure = routeDepartureTime("TRANSIT", pair.from.departureTime, now);
        return selectMotisRoute(
          result.itineraries,
          departure?.getTime() ?? now,
          language,
          cache,
          signal,
        );
      }),
    );
    fallback = [];
    for (const [index, request] of work.entries()) {
      const route = resolved[index];
      if (route) request.finish(route);
      else fallback.push(request);
    }
  }
  if (tripId && fallback.length && !signal.aborted) {
    const missing: PendingRoute[] = [];
    for (let i = 0; i < fallback.length; i += 500) {
      const group = fallback.slice(i, i + 500);
      const legs = group.map(({ pair: { from, to } }) => ({
        from: from.placeId,
        to: to.placeId,
        mode: to.travelMode,
        departureTime: routeDepartureTime(to.travelMode, from.departureTime)?.toISOString(),
      }));
      const routes = signal.aborted
        ? null
        : await readPlannerRoutes({ data: { tripId, language, legs }, signal }).catch(() => null);
      for (const [index, request] of group.entries()) {
        const leg = routes?.[index];
        if (leg) request.finish(leg);
        else missing.push(request);
      }
    }
    fallback = missing;
  }
  if (!fallback.length) return;
  const google = signal.aborted ? null : await createGoogleRouteAdapter(language).catch(() => null);
  if (!google) {
    for (const request of fallback) request.finish(null);
    return;
  }
  const groups = googleGroups(fallback);
  const queue = groups.values();
  async function compute(adapter: GoogleRouteAdapter) {
    for (const group of queue) await computeGroup(adapter, group, signal);
  }
  await Promise.all(Array.from({ length: Math.min(16, groups.length) }, () => compute(google)));
}

// Ten intermediate stops stay within the lower-priced waypoint tier. Transit
// doesn't accept intermediates, and a timed drive needs its own departure.
function googleGroups(requests: PendingRoute[]) {
  const groups: PendingRoute[][] = [];
  let chain: PendingRoute[] | undefined;
  const now = Date.now();
  for (const request of requests) {
    const { from, to } = request.pair;
    if (to.travelMode === "TRANSIT" || routeDepartureTime(to.travelMode, from.departureTime, now)) {
      groups.push([request]);
      chain = undefined;
      continue;
    }
    // Stop identity also separates missing places, cached gaps and alternative branches.
    if (
      chain &&
      chain.length < 11 &&
      chain.at(-1)?.pair.to === from &&
      from.travelMode === to.travelMode
    ) {
      chain.push(request);
    } else {
      chain = [request];
      groups.push(chain);
    }
  }
  return groups;
}

async function computeGroup(
  google: GoogleRouteAdapter,
  group: PendingRoute[],
  signal: AbortSignal,
): Promise<void> {
  const first = group[0];
  const last = group.at(-1);
  if (!first || !last) return;
  const { from } = first.pair;
  const { to } = last.pair;
  if (signal.aborted) {
    for (const request of group) request.finish(null);
    return;
  }
  const via: MapStop[] = [];
  for (const request of group) {
    if (request !== first) via.push(request.pair.from);
  }
  const routes = await google
    .compute(from, to, routeDepartureTime(to.travelMode, from.departureTime), via)
    .catch(() => null);
  // One unreachable stop can leave an otherwise routable chain with no
  // itinerary. Isolate that gap, but never multiply network or quota errors.
  if (routes && routes.length !== group.length && group.length > 1) {
    const middle = Math.floor(group.length / 2);
    await computeGroup(google, group.slice(0, middle), signal);
    await computeGroup(google, group.slice(middle), signal);
    return;
  }
  for (const [index, request] of group.entries()) request.finish(routes?.[index] ?? null);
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
  if (signal.aborted) return results;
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
