import { googleQueue } from "~/features/google/queue";
import { computeGoogleWalk } from "~/features/google/route-adapter";
import type { TripLanguage } from "~/features/trip/model";
import type { ComputedRoute, MotisLeg, RoutePathPoint } from "./model";
import type { RouteCache } from "./route-legs";

const queue = googleQueue();
const walkLifetimeMs = 24 * 60 * 60_000;

function walkingRoute(
  leg: MotisLeg,
  language: TripLanguage,
  cache: RouteCache,
  signal: AbortSignal,
) {
  const from = leg.path[0];
  const to = leg.path.at(-1);
  if (!from || !to || (from.lat === to.lat && from.lng === to.lng)) return null;

  const key = `walk:${language}:${from.lat},${from.lng}:${to.lat},${to.lng}`;
  const now = Date.now();
  let entry = cache.get(key);
  if (!entry || entry.expires <= now || entry.batch?.controller.signal.aborted) {
    const batch = { controller: new AbortController(), readers: 0 };
    const promise = queue(batch.controller.signal, () => computeGoogleWalk(from, to, language))
      .catch(() => null)
      .then((route) => {
        const current = cache.get(key);
        if (current?.batch === batch) {
          if (route) current.batch = null;
          else cache.delete(key);
        }
        return route;
      });
    entry = { promise, batch, expires: now + walkLifetimeMs };
    cache.set(key, entry);
  }
  // Different journeys can share a queued walk even if one view closes.
  const batch = entry.batch;
  if (!batch) return entry.promise;
  batch.readers++;
  const release = () => {
    if (--batch.readers === 0) batch.controller.abort();
  };
  signal.addEventListener("abort", release, { once: true });
  return entry.promise.finally(() => {
    if (!signal.aborted) {
      signal.removeEventListener("abort", release);
      release();
    }
  });
}

export async function selectMotisRoute(
  itineraries: MotisLeg[][],
  earliest: number,
  language: TripLanguage,
  cache: RouteCache,
  signal: AbortSignal,
): Promise<ComputedRoute | null> {
  // Refine independent walks together, but only pay for later plans after a missed connection.
  for (const legs of itineraries) {
    if (signal.aborted) return null;
    const walks = await Promise.all(
      legs.map((leg) => (leg.mode === "WALK" ? walkingRoute(leg, language, cache, signal) : null)),
    );
    if (signal.aborted) return null;
    const route = combine(legs, walks, earliest);
    if (route) return route;
  }
  return null;
}

function combine(
  legs: MotisLeg[],
  walks: (ComputedRoute | null)[],
  earliest: number,
): ComputedRoute | null {
  let start: number | undefined;
  let arrival = earliest;
  for (const [index, leg] of legs.entries()) {
    if (leg.mode === "WALK") {
      arrival += walks[index]?.durationMillis ?? leg.endMillis - leg.startMillis;
    } else {
      if (arrival > leg.startMillis) return null;
      // Leave just in time for the first ride. Later walks consume transfer slack,
      // not extra journey time, because each ride still leaves on its timetable.
      start ??= leg.startMillis - (arrival - earliest);
      arrival = leg.endMillis;
    }
  }
  if (start === undefined) return null;

  const only = legs[0];
  if (legs.length === 1 && only) {
    return {
      durationMillis: arrival - start,
      path: only.path,
      distanceMeters: only.distanceMeters,
      geometryQuality: only.geometryQuality,
    };
  }

  const path: RoutePathPoint[] = [];
  let distanceMeters: number | null = 0;
  let detailed = true;
  for (const [index, leg] of legs.entries()) {
    const segment = walks[index] ?? leg;
    if (segment.distanceMeters === null) distanceMeters = null;
    else if (distanceMeters !== null) distanceMeters += segment.distanceMeters;
    if (segment.geometryQuality !== "detailed") detailed = false;
    for (const point of segment.path) {
      const last = path.at(-1);
      if (last?.lat !== point.lat || last.lng !== point.lng) path.push(point);
    }
  }
  return {
    path,
    durationMillis: arrival - start,
    distanceMeters,
    geometryQuality: detailed ? "detailed" : "approximate",
  };
}
