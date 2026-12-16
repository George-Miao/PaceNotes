import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MotisRouteBatch } from "./model";
import { computeMotisRoutes, decodePolyline } from "./motis.server";

const routeRequest: MotisRouteBatch["routes"][number] = {
  id: "tokyo",
  from: { latitude: 35.6812, longitude: 139.7671, countryCode: "JP" },
  to: { latitude: 35.658, longitude: 139.7016, countryCode: "JP" },
  departureTime: "2027-04-10T09:00:00+09:00",
};
const batch: MotisRouteBatch = { routes: [routeRequest] };

function validPlan(legGeometry = { points: "_}rtE_e~vXowHowHowHowH", precision: 5, length: 3 }) {
  return Response.json({
    itineraries: [
      {
        duration: 900,
        legs: [
          {
            mode: "RAIL",
            startTime: "2027-04-10T00:00:00Z",
            endTime: "2027-04-10T00:15:00Z",
            duration: 900,
            distance: 12_300,
            legGeometry,
          },
        ],
      },
    ],
  });
}

beforeEach(() => {
  vi.stubEnv("MOTIS_URL", undefined);
  vi.stubEnv("MOTIS_TIMEOUT_MS", undefined);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("MOTIS route adapter", () => {
  it("returns a typed fallback when MOTIS is disabled", async () => {
    expect(await computeMotisRoutes(batch)).toEqual({
      routes: [{ id: "tokyo", state: "fallback" }],
    });
  });

  it("validates and converts a MOTIS itinerary", async () => {
    process.env.MOTIS_URL = "http://motis.test:8080";
    const fetch = vi.fn(async (_input: RequestInfo | URL) => validPlan());
    vi.stubGlobal("fetch", fetch);

    expect(await computeMotisRoutes(batch)).toEqual({
      routes: [
        {
          id: "tokyo",
          state: "ready",
          durationMillis: 900_000,
          distanceMeters: 12_300,
          geometryQuality: "detailed",
          path: [
            { lat: 35, lng: 135, altitude: 0 },
            { lat: 35.05, lng: 135.05, altitude: 0 },
            { lat: 35.1, lng: 135.1, altitude: 0 },
          ],
        },
      ],
    });
    const requestUrl = new URL(String(fetch.mock.calls[0]?.[0]));
    expect(requestUrl.pathname).toBe("/api/v6/plan");
    expect(requestUrl.searchParams.get("transitModes")).toBe("TRANSIT");
    expect(requestUrl.searchParams.get("radius")).toBe("1000");
    expect(requestUrl.searchParams.get("time")).toBe(batch.routes[0]?.departureTime);
  });

  it("keeps the successful legs in order and continues after provider failures", async () => {
    vi.stubEnv("MOTIS_URL", "http://motis.test:8080");
    const routes = Array.from({ length: 12 }, (_, index) => ({ ...routeRequest, id: `${index}` }));
    const fetch = vi
      .fn(async () => validPlan())
      .mockRejectedValueOnce(new Error("Connection lost"))
      .mockResolvedValueOnce(Response.json({ itineraries: "invalid" }));
    vi.stubGlobal("fetch", fetch);

    const result = await computeMotisRoutes({ routes });
    expect(result.routes.map(({ id, state }) => ({ id, state }))).toEqual(
      routes.map(({ id }, index) => ({ id, state: index < 2 ? "fallback" : "ready" })),
    );
  });

  it("keeps finished legs and stops starting requests at the shared deadline", async () => {
    vi.useFakeTimers();
    vi.stubEnv("MOTIS_URL", "http://motis.test:8080");
    vi.stubEnv("MOTIS_TIMEOUT_MS", "25");
    const routes = Array.from({ length: 20 }, (_, index) => ({ ...routeRequest, id: `${index}` }));
    const fetch = vi
      .fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        const signal = init?.signal;
        if (!signal) throw new Error("Missing deadline");
        signal.throwIfAborted();
        const { promise, reject } = Promise.withResolvers<Response>();
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        return promise;
      })
      .mockResolvedValueOnce(validPlan());
    vi.stubGlobal("fetch", fetch);

    const pending = computeMotisRoutes({ routes });
    await vi.advanceTimersByTimeAsync(25);
    const result = await pending;
    expect(result.routes.map(({ id, state }) => ({ id, state }))).toEqual(
      routes.map(({ id }, index) => ({ id, state: index === 0 ? "ready" : "fallback" })),
    );
    expect(fetch.mock.calls.length).toBeLessThan(routes.length);
  });

  it("does not report a partial distance when a transit leg has no distance", async () => {
    process.env.MOTIS_URL = "http://motis.test:8080";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          itineraries: [
            {
              duration: 2_700,
              legs: [
                {
                  mode: "WALK",
                  startTime: "2027-04-10T00:00:00Z",
                  endTime: "2027-04-10T00:05:00Z",
                  duration: 300,
                  distance: 500,
                  legGeometry: {
                    points: "_p~iF~ps|U_ulLnnqC_mqNvxq`@",
                    precision: 5,
                    length: 3,
                  },
                },
                {
                  mode: "RAIL",
                  startTime: "2027-04-10T00:05:00Z",
                  endTime: "2027-04-10T00:45:00Z",
                  duration: 2_400,
                  legGeometry: {
                    points: "_p~iF~ps|U_ulLnnqC_mqNvxq`@",
                    precision: 5,
                    length: 3,
                  },
                },
              ],
            },
          ],
        }),
      ),
    );

    const route = (await computeMotisRoutes(batch)).routes[0];
    if (route?.state !== "ready") throw new Error("Expected a ready MOTIS route");
    expect(route.distanceMeters).toBeNull();
    expect(route.geometryQuality).toBe("approximate");
  });

  it.each([
    ["too few points", "_p~iF~ps|U_ulLnnqC_mqNvxq`@", 5, 4],
    ["too many points", "????", 5, 1],
    ["truncated longitude", "?_", 5, 1],
    ["invalid character", ">?", 5, 1],
    ["overlong delta", "_________??", 10, 1],
    ["invalid latitude", "uD?", 0, 1],
    ["invalid longitude", "?iJ", 0, 1],
  ] as const)("falls back only for the route with %s", async (_, points, precision, length) => {
    vi.stubEnv("MOTIS_URL", "http://motis.test:8080");
    vi.stubGlobal(
      "fetch",
      vi
        .fn(async () => validPlan())
        .mockResolvedValueOnce(validPlan({ points, precision, length })),
    );

    const { routes } = await computeMotisRoutes({
      routes: [routeRequest, { ...routeRequest, id: "next" }],
    });
    expect(routes).toMatchObject([
      { id: "tokyo", state: "fallback" },
      { id: "next", state: "ready" },
    ]);
  });
});

describe("MOTIS encoded geometry", () => {
  it("preserves large longitude deltas across the date line", () => {
    expect(decodePolyline("m_t||Sar`yhrAL~qi`r}D", 7)).toEqual([
      { lat: 35.1234567, lng: 139.7654321, altitude: 0 },
      { lat: 35.123456, lng: -179.9999999, altitude: 0 },
    ]);
  });

  it("retains all ten decimals and the full width of a signed delta", () => {
    expect(decodePolyline("}~rwdkks@__gpjwwgB|~fpjwwgB~~navoppE__swdkks@__gpjwwgB", 10)).toEqual([
      { lat: 89.9999999999, lng: 180, altitude: 0 },
      { lat: -90, lng: -180, altitude: 0 },
      { lat: 0, lng: 0, altitude: 0 },
    ]);
  });

  it("decodes the response precision into provider-neutral map points", () => {
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@", 5)).toEqual([
      { lat: 38.5, lng: -120.2, altitude: 0 },
      { lat: 40.7, lng: -120.95, altitude: 0 },
      { lat: 43.252, lng: -126.453, altitude: 0 },
    ]);
  });
});
