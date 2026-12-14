import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GooglePlaceView } from "~/features/google/google";
import * as google from "~/features/google/route-adapter";
import { type MapStop, motisRouteBatchSchema } from "./model";
import { readMotisLegs, readRouteLegs, routeDepartureTime } from "./route-legs";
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

  it("keeps shared work alive when one view closes, without leaking MOTIS results to public viewers", async () => {
    const places = new Map<string, GooglePlaceView>();
    const gate = Promise.withResolvers<void>();
    const detail = { geometryQuality: "approximate" as const, path: [], distanceMeters: null };
    const motis = vi
      .spyOn(routes, "readMotisRoutes")
      .mockImplementation(async ({ data, signal }) => {
        await gate.promise;
        if (signal?.aborted) throw new Error("Cancelled");
        return {
          routes: motisRouteBatchSchema.parse(data).routes.map(({ id }) => ({
            ...detail,
            id,
            state: "ready" as const,
            durationMillis: 60_000,
          })),
        };
      });
    const compute = vi.fn(async () => ({ ...detail, durationMillis: 180_000 }));
    vi.spyOn(google, "createGoogleRouteAdapter").mockResolvedValue({ compute });
    const pair = { id: "request", planId: "day", from, to };
    const copy = {
      ...pair,
      from: { ...from, id: "linked" },
      to: { ...to, id: "copy", color: "green" },
    };
    const closing = new AbortController();
    const signal = new AbortController().signal;
    const first = readRouteLegs([pair], "en", true, places, closing.signal);
    const second = readRouteLegs([copy], "en", true, places, signal);
    closing.abort();
    gate.resolve();
    await first;
    expect(await second).toMatchObject([
      { fromId: "linked", toId: "copy", color: "green", durationMinutes: 1 },
    ]);
    expect(await readRouteLegs([pair], "en", false, places, signal)).toMatchObject([
      { durationMinutes: 3 },
    ]);
    expect(await readRouteLegs([pair], "en", true, places, signal)).toMatchObject([
      { durationMinutes: 1 },
    ]);
    expect(motis).toHaveBeenCalledTimes(1);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("reuses walking calculations but distinguishes scheduled departures and modes on the same path", async () => {
    const motis = vi.spyOn(routes, "readMotisRoutes").mockResolvedValue({ routes: [] });
    const compute = vi.fn(async (_from: MapStop, to: MapStop, departure: Date | undefined) => ({
      geometryQuality: "approximate" as const,
      path: [],
      distanceMeters: null,
      durationMillis:
        ((departure?.getUTCHours() ?? 1) + (to.travelMode === "TRANSIT" ? 10 : 0)) * 60_000,
    }));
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

  it.each([null, "leg-0", "leg-500"])(
    "keeps eligible legs outside a failed batch (%s)",
    async (failedLeg) => {
      vi.spyOn(routes, "readMotisRoutes").mockImplementation(async ({ data }) => {
        const batch = motisRouteBatchSchema.parse(data);
        if (batch.routes.some(({ id }) => id === failedLeg)) throw new Error("Request failed");
        return {
          routes: batch.routes.map(({ id }) => ({
            id,
            state: "ready" as const,
            durationMillis: 60_000,
            distanceMeters: null,
            geometryQuality: "approximate" as const,
            path: [],
          })),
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
