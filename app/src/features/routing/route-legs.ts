import { useEffect, useMemo, useRef, useState } from "react";
import type { GooglePlaceView } from "~/features/google/google";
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

type RoutePair = {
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

export function useRouteLegs(
  plans: RouteLegPlan[],
  language: TripLanguage,
  allowMotis: boolean,
  places: ReadonlyMap<string, GooglePlaceView>,
): ReadonlyMap<string, RouteLeg[]> {
  const routeKey = useMemo(
    () => routePlansInputKey(plans, language, allowMotis),
    [plans, language, allowMotis],
  );
  const [routeState, setRouteState] = useState<{
    key: string;
    legs: ReadonlyMap<string, RouteLeg[]>;
  }>(() => ({ key: "", legs: new Map() }));
  const plansRef = useRef(plans);
  const completedKey = useRef<string | null>(null);
  const task = useRef<{ key: string; cancel: () => void } | null>(null);
  plansRef.current = plans;
  const colorKey = useMemo(() => routePlansColorKey(plans), [plans]);

  useEffect(
    () => () => {
      task.current?.cancel();
      task.current = null;
    },
    [],
  );

  useEffect(() => {
    if (routeKey !== routePlansInputKey(plansRef.current, language, allowMotis)) return;
    if (completedKey.current === routeKey || task.current?.key === routeKey) return;
    task.current?.cancel();
    completedKey.current = null;

    const activePlans = plansRef.current;
    const activePlanIds = new Set(activePlans.map((plan) => plan.id));
    const pairs = routePairs(activePlans);
    setRouteState((current) => ({
      key: routeKey,
      legs: initializeLegs(current.legs, activePlans, activePlanIds),
    }));
    if (pairs.length === 0) {
      completedKey.current = routeKey;
      task.current = null;
      return;
    }

    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      const computed = await readRouteLegs(pairs, language, allowMotis, places, controller.signal);
      if (controller.signal.aborted || task.current?.key !== routeKey) return;
      const byPlan = new Map<string, RouteLeg[]>();
      for (const [index, pair] of pairs.entries()) {
        const leg = computed[index];
        if (!leg) continue;
        const legs = byPlan.get(pair.planId) ?? [];
        legs.push(leg);
        byPlan.set(pair.planId, legs);
      }
      setRouteState((current) => ({
        key: routeKey,
        legs: mergeComputedLegs(current.legs, plansRef.current, byPlan),
      }));
      completedKey.current = routeKey;
      task.current = null;
    }, 450);

    task.current = {
      key: routeKey,
      cancel: () => {
        controller.abort();
        window.clearTimeout(timeout);
      },
    };
  }, [routeKey, language, allowMotis, places]);

  useEffect(() => {
    if (colorKey !== routePlansColorKey(plansRef.current)) return;
    const colorsByPlan = new Map(
      plansRef.current.map((plan) => [
        plan.id,
        new Map(plan.stops.map((stop) => [stop.id, stop.color])),
      ]),
    );
    setRouteState((current) => {
      let changed = false;
      const next = new Map(current.legs);
      for (const [planId, colors] of colorsByPlan) {
        const legs = current.legs.get(planId);
        if (!legs) continue;
        let planChanged = false;
        const nextLegs = legs.map((leg) => {
          const color = colors.get(leg.toId);
          if (!color || color === leg.color) return leg;
          changed = true;
          planChanged = true;
          return { ...leg, color };
        });
        if (planChanged) next.set(planId, nextLegs);
      }
      return changed ? { ...current, legs: next } : current;
    });
  }, [colorKey]);

  const activePlanIds = new Set(plans.map((plan) => plan.id));
  const legsByPlan =
    routeState.key === routeKey
      ? routeState.legs
      : initializeLegs(routeState.legs, plans, activePlanIds);
  if ([...legsByPlan.keys()].every((planId) => activePlanIds.has(planId))) return legsByPlan;
  return new Map([...legsByPlan].filter(([planId]) => activePlanIds.has(planId)));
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

// The main map, its overlays and the comparison share one transient set of Google places.
// Cache only provider results: each caller still owns its item IDs, day color and ordering.
type Batch = { controller: AbortController; readers: number };
type Calculation = {
  promise: Promise<ComputedRoute | null>;
  batch: Batch | null;
  expires: number;
};
type PendingRoute = { pair: RoutePair; finish: (route: ComputedRoute | null) => void };
const calculations = new WeakMap<ReadonlyMap<string, GooglePlaceView>, Map<string, Calculation>>();
const maximumCachedRoutes = 2_000;
const routeLifetimeMs = 5 * 60_000;

export function routeCalculationKey(from: MapStop, to: MapStop, now: number): string {
  return JSON.stringify([
    from.placeId,
    from.countryCode,
    to.placeId,
    to.countryCode,
    to.travelMode,
    routeDepartureTime(to.travelMode, from.departureTime, now)?.getTime(),
  ]);
}

export async function readRouteLegs(
  pairs: readonly RoutePair[],
  language: TripLanguage,
  allowMotis: boolean,
  places: ReadonlyMap<string, GooglePlaceView>,
  signal: AbortSignal,
): Promise<RouteLeg[]> {
  const cache = calculations.get(places) ?? new Map<string, Calculation>();
  if (!cache.size) calculations.set(places, cache);
  const now = Date.now();
  const batch: Batch = { controller: new AbortController(), readers: 0 };
  const subscriptions = new Set<Batch>();
  const work: PendingRoute[] = [];
  const legs = pairs.map((pair) => {
    const key = `${allowMotis}:${language}:${routeCalculationKey(pair.from, pair.to, now)}`;
    let entry = cache.get(key);
    if (!entry || entry.expires <= now || entry.batch?.controller.signal.aborted) {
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
    return entry.promise.then((route) => (route ? readyLeg(pair, route) : unavailableLeg(pair)));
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

function initializeLegs(
  current: ReadonlyMap<string, RouteLeg[]>,
  plans: RouteLegPlan[],
  activePlanIds: ReadonlySet<string>,
): ReadonlyMap<string, RouteLeg[]> {
  const next = new Map([...current].filter(([planId]) => activePlanIds.has(planId)));
  for (const plan of plans) {
    const currentLegs = current.get(plan.id) ?? [];
    const pairs = routePairs([plan]);
    next.set(
      plan.id,
      pairs.map((pair) => {
        const previous = currentLegs.find(
          (leg) =>
            leg.fromId === pair.from.id &&
            leg.toId === pair.to.id &&
            leg.from.placeId === pair.from.placeId &&
            leg.to.placeId === pair.to.placeId &&
            leg.mode === pair.to.travelMode,
        );
        return previous?.path.length
          ? { ...previous, color: pair.to.color, state: "stale" }
          : {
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
              state: "updating",
            };
      }),
    );
  }
  return next;
}

function mergeComputedLegs(
  current: ReadonlyMap<string, RouteLeg[]>,
  plans: RouteLegPlan[],
  computed: ReadonlyMap<string, RouteLeg[]>,
): ReadonlyMap<string, RouteLeg[]> {
  const next = new Map(current);
  for (const plan of plans) {
    const currentLegs = current.get(plan.id) ?? [];
    next.set(
      plan.id,
      (computed.get(plan.id) ?? []).map((leg) => {
        if (leg.state !== "unavailable") return leg;
        const previous = currentLegs.find(
          (candidate) =>
            candidate.fromId === leg.fromId &&
            candidate.toId === leg.toId &&
            candidate.mode === leg.mode,
        );
        return previous?.path.length ? { ...previous, state: "stale" } : leg;
      }),
    );
  }
  return next;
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

function unavailableLeg(pair: RoutePair): RouteLeg {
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
    state: "unavailable",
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

function routePlansInputKey(
  plans: RouteLegPlan[],
  language: TripLanguage,
  allowMotis: boolean,
): string {
  return `${allowMotis}:${language}:${JSON.stringify(plans.map((plan) => [plan.id, routePlanInputKey(plan)]))}`;
}

function routePlanInputKey(plan: RouteLegPlan): string {
  return JSON.stringify(
    plan.stops.map((stop) => [
      stop.id,
      stop.placeId,
      stop.latitude,
      stop.longitude,
      stop.countryCode,
      stop.travelMode,
      stop.breakBefore === true,
      stop.departureTime ?? null,
    ]),
  );
}

function routePlansColorKey(plans: RouteLegPlan[]): string {
  return JSON.stringify(
    plans.map((plan) => [plan.id, plan.stops.map((stop) => [stop.id, stop.color])]),
  );
}

function routePoint(stop: MapStop): RoutePoint {
  return {
    placeId: stop.placeId,
    latitude: stop.latitude,
    longitude: stop.longitude,
  };
}
