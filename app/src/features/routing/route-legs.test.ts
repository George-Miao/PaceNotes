import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as planner from "~/features/google/planner.functions";
import * as google from "~/features/google/route-adapter";
import { type MapStop, type MotisLeg, motisRouteBatchSchema } from "./model";
import {
  cachedRouteLeg,
  type RouteCache,
  readMotisLegs,
  readRouteLegs,
  routeDepartureTime,
  routePairs,
} from "./route-legs";
import * as routes from "./routes.functions";

describe("MOTIS leg batches", () => {
  const from: MapStop = {
    id: "origin",
    placeId: "origin",
    label: "Origin",
    index: 0,
    latitude: 35.68,
    longitude: 139.76,
    countryCode: "JP",
    color: "blue",
    textColor: "white",
    travelMode: "TRANSIT",
  };
  const to = { ...from, id: "destination", placeId: "destination", index: 1, latitude: 35.65 };
  const pairs = Array.from({ length: 501 }, (_, index) => ({
    id: `leg-${index}`,
    planId: "trip",
    from,
    to,
  }));

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const departureTime = "2099-01-01T00:00:00Z";
  const point = (offset: number) => ({ lat: 35 + offset / 100, lng: 139, altitude: 0 });
  function segment(mode: string, from: number, start: number, end: number): MotisLeg {
    return {
      mode,
      startMillis: Date.parse(departureTime) + start * 60_000,
      endMillis: Date.parse(departureTime) + end * 60_000,
      path: [point(from), point(from + 1)],
      geometryQuality: mode === "WALK" ? "approximate" : "detailed",
      distanceMeters: mode === "WALK" ? 300 : 2000,
    };
  }

  function rail(id: string) {
    return { id, state: "ready" as const, itineraries: [[segment("RAIL", 0, 0, 1)]] };
  }

  it("refines walks in parallel, reuses them across departures and checks access and transfer slack", async () => {
    const itinerary = (first: number, second: number) => [
      segment("WALK", 0, first - 5, first),
      segment("RAIL", 1, first, 20),
      segment("WALK", 2, 20, 25),
      segment("BUS", 3, second, second + 10),
      segment("WALK", 4, second + 10, second + 13),
    ];
    vi.spyOn(routes, "readMotisRoutes").mockResolvedValue({
      routes: [
        {
          id: "trip",
          state: "ready",
          itineraries: [itinerary(5, 30), itinerary(9, 27), itinerary(9, 30)],
        },
      ],
    });
    const gate = Promise.withResolvers<void>();
    const walk = vi.spyOn(google, "computeGoogleWalk").mockImplementation(async (a, b) => {
      await gate.promise;
      return {
        path: [
          { ...a, altitude: 0 },
          { ...a, lng: 139.01, altitude: 0 },
          { ...b, altitude: 0 },
        ],
        geometryQuality: "detailed",
        distanceMeters: 600,
        durationMillis: (a.lat === 35 ? 6 : a.lat === 35.02 ? 8 : 4) * 60_000,
      };
    });
    const cache: RouteCache = new Map();
    const request = (time: string) =>
      readRouteLegs(
        [{ id: "trip", planId: "day", from: { ...from, departureTime: time }, to }],
        "en",
        true,
        cache,
        new AbortController().signal,
      );
    const pending = request(departureTime);
    await vi.waitFor(() => expect(walk).toHaveBeenCalledTimes(3));
    gate.resolve();
    const [result] = await pending;
    expect(result).toMatchObject({
      state: "ready",
      durationMinutes: 41,
      distanceMeters: 5800,
      geometryQuality: "detailed",
    });
    expect(result?.path).toEqual([
      point(0),
      { ...point(0), lng: 139.01 },
      point(1),
      point(2),
      { ...point(2), lng: 139.01 },
      point(3),
      point(4),
      { ...point(4), lng: 139.01 },
      point(5),
    ]);
    expect(await request("2099-01-01T00:03:00Z")).toMatchObject([{ durationMinutes: 41 }]);
    expect(walk).toHaveBeenCalledTimes(3);
  });

  it("keeps a failed walk without discarding successful directions or inventing a total distance", async () => {
    const ride = { ...segment("BUS", 1, 5, 20), distanceMeters: null };
    vi.spyOn(routes, "readMotisRoutes").mockResolvedValue({
      routes: [
        {
          id: "trip",
          state: "ready",
          itineraries: [[segment("WALK", 0, 0, 5), ride, segment("WALK", 2, 20, 25)]],
        },
      ],
    });
    const turn = { ...point(2), lng: 139.01 };
    vi.spyOn(google, "computeGoogleWalk")
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockResolvedValueOnce({
        durationMillis: 420_000,
        distanceMeters: 800,
        path: [point(2), turn, point(3)],
        geometryQuality: "detailed",
      });
    expect(
      await readRouteLegs(
        [{ id: "trip", planId: "day", from: { ...from, departureTime }, to }],
        "en",
        true,
        new Map(),
        new AbortController().signal,
      ),
    ).toMatchObject([
      {
        state: "ready",
        durationMinutes: 27,
        distanceMeters: null,
        geometryQuality: "approximate",
        path: [point(0), point(1), point(2), turn, point(3)],
      },
    ]);
  });

  it("falls back to Google transit if even the last departure is unreachable", async () => {
    vi.spyOn(routes, "readMotisRoutes").mockResolvedValue({
      routes: [
        {
          id: "trip",
          state: "ready",
          itineraries: [[segment("WALK", 0, 0, 5), segment("BUS", 1, 5, 20)]],
        },
      ],
    });
    vi.spyOn(google, "computeGoogleWalk").mockResolvedValue({
      durationMillis: 301_000,
      distanceMeters: 500,
      path: [point(0), point(1)],
      geometryQuality: "detailed",
    });
    vi.spyOn(planner, "readPlannerRoutes").mockResolvedValue([
      {
        durationMillis: 1_800_000,
        distanceMeters: 3200,
        path: [point(0), point(2)],
        geometryQuality: "detailed",
      },
    ]);
    expect(
      await readRouteLegs(
        [{ id: "trip", planId: "day", from: { ...from, departureTime }, to }],
        "en",
        true,
        new Map(),
        new AbortController().signal,
        "trip",
      ),
    ).toMatchObject([{ state: "ready", durationMinutes: 30, distanceMeters: 3200 }]);
  });

  it("keeps shared work alive when one view closes, without leaking MOTIS results to public viewers", async () => {
    const cache: RouteCache = new Map();
    const gate = Promise.withResolvers<void>();
    const detail = { geometryQuality: "approximate" as const, path: [], distanceMeters: null };
    const motis = vi
      .spyOn(routes, "readMotisRoutes")
      .mockImplementation(async ({ data, signal }) => {
        await gate.promise;
        if (signal?.aborted) throw new Error("Cancelled");
        return {
          routes: motisRouteBatchSchema.parse(data).routes.map(({ id }) => rail(id)),
        };
      });
    const compute = vi.fn(async () => [{ ...detail, durationMillis: 180_000 }]);
    vi.spyOn(google, "createGoogleRouteAdapter").mockResolvedValue({ compute });
    const pair = { id: "request", planId: "day", from, to };
    const copy = {
      ...pair,
      from: { ...from, id: "linked" },
      to: { ...to, id: "copy", color: "green" },
    };
    const closing = new AbortController();
    const signal = new AbortController().signal;
    const first = readRouteLegs([pair], "en", true, cache, closing.signal);
    const second = readRouteLegs([copy], "en", true, cache, signal);
    closing.abort();
    const reverse = { ...pair, id: "reverse", from: to, to: from };
    const skipped = readRouteLegs([copy, reverse], "en", true, cache, closing.signal);
    expect(motis).toHaveBeenCalledTimes(1);
    expect(await skipped).toMatchObject([
      { fromId: "linked", toId: "copy", state: "unavailable" },
      { fromId: "destination", toId: "origin", state: "unavailable" },
    ]);
    expect(await readMotisLegs(pairs, closing.signal)).toEqual(new Map());

    gate.resolve();
    await first;
    expect(await second).toMatchObject([
      { fromId: "linked", toId: "copy", color: "green", durationMinutes: 1 },
    ]);
    const now = Date.now();
    expect(cachedRouteLeg(copy, "en", true, cache, now)).toMatchObject({
      color: "green",
      durationMinutes: 1,
    });
    expect(cachedRouteLeg(copy, "en", false, cache, now).state).toBe("unavailable");
    expect(cachedRouteLeg(copy, "en", true, cache, now + 60 * 60_000).state).toBe("unavailable");
    expect(compute).not.toHaveBeenCalled();
    expect(await readRouteLegs([pair], "en", false, cache, signal)).toMatchObject([
      { durationMinutes: 3 },
    ]);
    expect(await readRouteLegs([pair], "en", true, cache, signal)).toMatchObject([
      { durationMinutes: 1 },
    ]);
    expect(motis).toHaveBeenCalledTimes(1);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("tries MOTIS first, then the shared cache, and sends only misses to the browser", async () => {
    const route = { geometryQuality: "approximate" as const, path: [], distanceMeters: null };
    vi.spyOn(routes, "readMotisRoutes").mockResolvedValue({
      routes: [rail("rail")],
    });
    const shared = vi
      .spyOn(planner, "readPlannerRoutes")
      .mockResolvedValue([{ ...route, durationMillis: 120_000 }, null]);
    const compute = vi.fn(async () => [{ ...route, durationMillis: 180_000 }]);
    vi.spyOn(google, "createGoogleRouteAdapter").mockResolvedValue({ compute });
    const drive = { ...to, travelMode: "DRIVING" as const };
    const walk = { ...to, travelMode: "WALKING" as const };
    const signal = new AbortController().signal;
    const result = await readRouteLegs(
      [
        { id: "rail", planId: "day", from, to },
        { id: "car", planId: "day", from, to: drive },
        { id: "walk", planId: "day", from, to: walk },
      ],
      "ja",
      true,
      new Map(),
      signal,
      "trip",
    );
    expect(result.map((leg) => leg.durationMinutes)).toEqual([1, 2, 3]);
    expect(shared.mock.calls[0]?.[0].data.legs).toEqual([
      { from: "origin", to: "destination", mode: "DRIVING" },
      { from: "origin", to: "destination", mode: "WALKING" },
    ]);
    expect(compute).toHaveBeenCalledExactlyOnceWith(from, walk, undefined, []);
  });

  it("reuses walking calculations but distinguishes scheduled departures and modes on the same path", async () => {
    const motis = vi.spyOn(routes, "readMotisRoutes").mockResolvedValue({ routes: [] });
    const compute = vi.fn(async (_from: MapStop, to: MapStop, departure: Date | undefined) => [
      {
        geometryQuality: "approximate" as const,
        path: [],
        distanceMeters: null,
        durationMillis:
          ((departure?.getUTCHours() ?? 1) + (to.travelMode === "TRANSIT" ? 10 : 0)) * 60_000,
      },
    ]);
    vi.spyOn(google, "createGoogleRouteAdapter").mockResolvedValue({ compute });
    const leg = (id: string, departure: string, travelMode: MapStop["travelMode"]) => ({
      id,
      planId: id,
      from: { ...from, countryCode: "FR", departureTime: `2099-01-01T${departure}:00Z` },
      to: { ...to, travelMode },
    });
    const result = await readRouteLegs(
      [
        leg("early", "08:00", "DRIVING"),
        leg("late", "09:00", "DRIVING"),
        leg("train", "09:00", "TRANSIT"),
        leg("walk", "08:00", "WALKING"),
        leg("walk-later", "09:00", "WALKING"),
      ],
      "en",
      true,
      new Map(),
      new AbortController().signal,
    );

    expect(result.map((leg) => leg.durationMinutes)).toEqual([8, 9, 19, 1, 1]);
    expect(compute).toHaveBeenCalledTimes(4);
    expect(motis).not.toHaveBeenCalled();
  });

  it("keeps each walking leg's duration through a batch, a cache hit and an unreachable stop", async () => {
    const stops = Array.from(
      { length: 5 },
      (_, index): MapStop => ({
        ...from,
        id: `stop-${index}`,
        placeId: `place-${index}`,
        index,
        travelMode: "WALKING",
      }),
    );
    const chain = routePairs([{ id: "day", stops }]);
    const compute = vi.fn(
      async (start: MapStop, end: MapStop, _time: Date | undefined, via: readonly MapStop[]) => {
        if (start.index < 2 && end.index >= 2) return [];
        return [...via, end].map((stop) => ({
          durationMillis: stop.index * 60_000,
          geometryQuality: "approximate" as const,
          path: [],
          distanceMeters: null,
        }));
      },
    );
    vi.spyOn(google, "createGoogleRouteAdapter").mockResolvedValue({ compute });
    const cache: RouteCache = new Map();
    const signal = new AbortController().signal;
    const legs = await readRouteLegs(chain, "en", false, cache, signal);
    expect(legs.map((leg) => leg.durationMinutes)).toEqual([1, null, 3, 4]);
    expect(compute.mock.calls[0]?.[3].map((stop) => stop.index)).toEqual([1, 2, 3]);
    compute.mockClear();
    const subset = await readRouteLegs(chain.slice(2), "en", false, cache, signal);
    expect(subset.map((leg) => leg.durationMinutes)).toEqual([3, 4]);
    expect(compute).not.toHaveBeenCalled();
  });

  it("does not fan out a provider error or combine a scheduled drive with its neighbors", async () => {
    const stops = Array.from(
      { length: 6 },
      (_, index): MapStop => ({
        ...from,
        id: String(index),
        placeId: String(index),
        index,
        travelMode: "DRIVING",
        ...(index === 2 ? { departureTime: "2099-01-01T12:00:00Z" } : {}),
      }),
    );
    const chain = routePairs([{ id: "day", stops }]);
    const compute = vi.fn(async (_from: MapStop, _to: MapStop, _time: Date | undefined) => {
      throw new Error("Provider unavailable");
    });
    vi.spyOn(google, "createGoogleRouteAdapter").mockResolvedValue({ compute });
    const legs = await readRouteLegs(chain, "en", false, new Map(), new AbortController().signal);
    expect(legs.map((leg) => leg.state)).toEqual(Array(5).fill("unavailable"));
    expect(
      compute.mock.calls.map(([a, b, time]) => [a.index, b.index, time?.toISOString()]),
    ).toEqual([
      [0, 2, undefined],
      [2, 3, "2099-01-01T12:00:00.000Z"],
      [3, 5, undefined],
    ]);
  });

  it.each([null, "leg-0", "leg-500"])(
    "keeps eligible legs outside a failed batch (%s)",
    async (failedLeg) => {
      vi.spyOn(routes, "readMotisRoutes").mockImplementation(async ({ data }) => {
        const batch = motisRouteBatchSchema.parse(data);
        if (batch.routes.some(({ id }) => id === failedLeg)) throw new Error("Request failed");
        return {
          routes: batch.routes.map(({ id }) => rail(id)),
        };
      });

      const results = await readMotisLegs(pairs, new AbortController().signal);
      if (failedLeg === null) {
        expect([...results.keys()]).toEqual(pairs.map(({ id }) => id));
      } else {
        expect(results.has(failedLeg)).toBe(false);
        expect(results.get(failedLeg === "leg-0" ? "leg-500" : "leg-0")?.state).toBe("ready");
      }
    },
  );
});

describe("route departure time", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-11T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("omits past and near-current provider timestamps", () => {
    expect(routeDepartureTime("DRIVING", "2026-09-10T09:00:00Z")).toBeUndefined();
    expect(routeDepartureTime("TRANSIT", "2026-09-11T12:00:30Z")).toBeUndefined();
  });

  it("keeps future driving and transit timestamps", () => {
    expect(routeDepartureTime("DRIVING", "2026-09-11T12:01:00Z")?.toISOString()).toBe(
      "2026-09-11T12:01:00.000Z",
    );
    expect(routeDepartureTime("TRANSIT", "2026-09-12T09:00:00Z")?.toISOString()).toBe(
      "2026-09-12T09:00:00.000Z",
    );
  });

  it("omits departure timestamps for walking routes", () => {
    expect(routeDepartureTime("WALKING", "2026-09-12T09:00:00Z")).toBeUndefined();
  });
});
