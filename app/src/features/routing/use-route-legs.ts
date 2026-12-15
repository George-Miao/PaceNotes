import { useContext, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useGoogleTripId } from "~/features/google/use-google-trip-id";
import type { TripLanguage } from "~/features/trip/model";
import { RouteCacheContext } from "./context";
import type { RouteLeg, RouteLegPlan } from "./model";
import { emptyLeg, type RoutePair, readRouteLegs, routePairs, routeRequestKey } from "./route-legs";

type Request = { pair: RoutePair; key: string };
type Flight = { controller: AbortController; keys: string[] };
type Legs = ReadonlyMap<string, RouteLeg[]>;

type Inputs = {
  byPlan: Map<string, Request[]>;
  distinct: Map<string, RoutePair>;
};

function routeInputs(
  plans: RouteLegPlan[],
  language: TripLanguage,
  allowMotis: boolean,
  previous: Inputs | undefined,
): Inputs {
  const now = Date.now();
  const byPlan = new Map<string, Request[]>();
  const distinct = new Map<string, RoutePair>();
  for (const plan of plans) byPlan.set(plan.id, []);
  for (const pair of routePairs(plans)) {
    const key = routeRequestKey(pair, language, allowMotis, now);
    byPlan.get(pair.planId)?.push({ pair, key });
    distinct.set(key, pair);
  }
  // Document updates can recreate every stop without changing any provider input.
  // Keep the debounce deadline and the rendered legs intact for those updates.
  if (previous && previous.distinct.size === distinct.size) {
    for (const key of distinct.keys()) {
      if (!previous.distinct.has(key)) return { byPlan, distinct };
    }
    return { byPlan, distinct: previous.distinct };
  }
  return { byPlan, distinct };
}

export function useRouteLegs(
  plans: RouteLegPlan[],
  language: TripLanguage,
  allowMotis: boolean,
): Legs {
  const tripId = useGoogleTripId();
  const cache = useContext(RouteCacheContext);
  if (!cache) throw new Error("Route calculations need a trip");
  const previous = useRef<Projection>(undefined);
  const inputs = useMemo(
    () => routeInputs(plans, language, allowMotis, previous.current?.inputs),
    [plans, language, allowMotis],
  );
  const { byPlan, distinct } = inputs;
  // Active results outlive the short-lived cache for revisiting previous routes.
  const [results, setResults] = useState(() => new Map<string, RouteLeg>());
  const flights = useRef(new Set<Flight>());
  const legs = useMemo(() => projectLegs(byPlan, results, previous.current), [byPlan, results]);
  useEffect(() => {
    previous.current = { inputs, results, legs };
  }, [inputs, results, legs]);

  const finish = useEffectEvent((flight: Flight, computed: RouteLeg[]) => {
    if (!flights.current.delete(flight)) return;
    const active = distinct;
    setResults((current) => {
      const next = new Map(current);
      for (const [index, key] of flight.keys.entries()) {
        const leg = computed[index];
        if (leg && active.has(key)) next.set(key, leg);
      }
      return next;
    });
  });

  useEffect(() => {
    const active = flights.current;
    return () => {
      for (const flight of active) flight.controller.abort();
      active.clear();
    };
  }, []);

  useEffect(() => {
    const missing = new Map(distinct);
    let removed = false;
    for (const key of results.keys()) {
      if (!missing.delete(key)) removed = true;
    }
    if (removed) {
      setResults((current) => {
        const next = new Map(current);
        for (const key of next.keys()) if (!distinct.has(key)) next.delete(key);
        return next;
      });
    }
    // A batch is shared work. Release it only when the last needed leg disappears.
    for (const flight of flights.current) {
      let needed = false;
      for (const key of flight.keys) if (missing.delete(key)) needed = true;
      if (!needed) {
        flights.current.delete(flight);
        flight.controller.abort();
      }
    }
    if (!missing.size) return;
    const timer = window.setTimeout(async () => {
      const controller = new AbortController();
      const flight = { controller, keys: [...missing.keys()] };
      flights.current.add(flight);
      const pairs = [...missing.values()];
      const computed = await readRouteLegs(
        pairs,
        language,
        allowMotis,
        cache,
        controller.signal,
        tripId,
      );
      finish(flight, computed);
    }, 450);
    return () => window.clearTimeout(timer);
  }, [distinct, results, language, allowMotis, cache, tripId]);
  return legs;
}

type Projection = {
  inputs: Inputs;
  results: ReadonlyMap<string, RouteLeg>;
  legs: Legs;
};

function projectLegs(
  byPlan: Map<string, Request[]>,
  results: ReadonlyMap<string, RouteLeg>,
  previous: Projection | undefined,
): Legs {
  const next = new Map<string, RouteLeg[]>();
  let changed = byPlan.size !== previous?.legs.size;
  for (const [id, requests] of byPlan) {
    const before = previous?.legs.get(id);
    const priorRequests = previous?.inputs.byPlan.get(id);
    let byDestination: Map<string, RouteLeg> | undefined;
    const legs = requests.map(({ key, pair }, index): RouteLeg => {
      const result = results.get(key);
      const { from, to } = pair;
      const old = before?.[index];
      if (
        old &&
        priorRequests?.[index]?.key === key &&
        previous?.results.get(key) === result &&
        old.fromId === from.id &&
        old.toId === to.id &&
        old.color === to.color
      )
        return old;
      if (result?.state !== "ready" && before) {
        if (old?.toId !== to.id) byDestination ??= new Map(before.map((leg) => [leg.toId, leg]));
        const prior = old?.toId === to.id ? old : byDestination?.get(to.id);
        if (
          prior?.path.length &&
          prior.fromId === from.id &&
          prior.from.placeId === from.placeId &&
          prior.from.latitude === from.latitude &&
          prior.from.longitude === from.longitude &&
          prior.to.placeId === to.placeId &&
          prior.to.latitude === to.latitude &&
          prior.to.longitude === to.longitude &&
          prior.mode === to.travelMode
        ) {
          return prior.state === "stale" && prior.color === to.color
            ? prior
            : { ...prior, state: "stale", color: to.color };
        }
      }
      if (!result) return emptyLeg(pair, "updating");
      if (result.fromId === from.id && result.toId === to.id && result.color === to.color)
        return result;
      return { ...result, fromId: from.id, toId: to.id, color: to.color };
    });
    // The map reuses polylines by day array identity.
    if (before && before.length === legs.length && legs.every((leg, i) => before[i] === leg)) {
      next.set(id, before);
    } else {
      changed = true;
      next.set(id, legs);
    }
  }
  return changed || !previous ? next : previous.legs;
}
