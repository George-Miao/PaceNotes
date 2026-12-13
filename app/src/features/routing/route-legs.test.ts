import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type MapStop, motisRouteBatchSchema } from "./model";
import { readMotisLegs, routeDepartureTime } from "./route-legs";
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
