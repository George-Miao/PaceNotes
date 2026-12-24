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

function validPlan() {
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
            legGeometry: {
              points: "_}rtE_e~vXowHowHowHowH",
              precision: 5,
              length: 3,
            },
          },
        ],
      },
    ],
  });
}

beforeEach(() => {
  vi.stubEnv("MOTIS_URL", undefined);
  vi.stubEnv("MOTIS_DATA_DIR", undefined);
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

  it("routes through the managed server unless an external URL takes precedence", async () => {
    vi.stubEnv("MOTIS_DATA_DIR", "/data/timetable");
    const fetch = vi.fn(async (_url: URL) => validPlan());
    vi.stubGlobal("fetch", fetch);
    await computeMotisRoutes(batch);
    vi.stubEnv("MOTIS_URL", "https://external.test");
    await computeMotisRoutes(batch);
    expect(fetch.mock.calls.map(([url]) => url.origin)).toEqual([
      "http://127.0.0.1:8080",
      "https://external.test",
    ]);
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
          itineraries: [
            [
              {
                mode: "RAIL",
                startMillis: Date.parse("2027-04-10T00:00:00Z"),
                endMillis: Date.parse("2027-04-10T00:15:00Z"),
                distanceMeters: 12_300,
                geometryQuality: "detailed",
                path: [
                  { lat: 35, lng: 135, altitude: 0 },
                  { lat: 35.05, lng: 135.05, altitude: 0 },
                  { lat: 35.1, lng: 135.1, altitude: 0 },
                ],
              },
            ],
          ],
        },
      ],
    });
    const requestUrl = new URL(String(fetch.mock.calls[0]?.[0]));
    expect(requestUrl.pathname).toBe("/api/v6/plan");
    expect(requestUrl.searchParams.get("transitModes")).toBe("TRANSIT");
    expect(requestUrl.searchParams.get("numItineraries")).toBe("3");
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

  it("retains walk endpoints without street data and keeps missing ride distances unknown", async () => {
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
                  from: { lat: 35.68, lon: 139.76 },
                  to: { lat: 35.685, lon: 139.76 },
                  legGeometry: { points: "", precision: 6, length: 0 },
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
    expect(route.itineraries[0]).toMatchObject([
      {
        mode: "WALK",
        geometryQuality: "approximate",
        path: [
          { lat: 35.68, lng: 139.76 },
          { lat: 35.685, lng: 139.76 },
        ],
      },
      { mode: "RAIL", distanceMeters: null, geometryQuality: "approximate" },
    ]);
  });

  it("falls back when MOTIS returns invalid geometry metadata", async () => {
    process.env.MOTIS_URL = "http://motis.test:8080";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          itineraries: [
            {
              duration: 900,
              legs: [
                {
                  mode: "RAIL",
                  startTime: "2027-04-10T00:00:00Z",
                  endTime: "2027-04-10T00:15:00Z",
                  duration: 900,
                  legGeometry: {
                    points: "_p~iF~ps|U_ulLnnqC_mqNvxq`@",
                    precision: 5,
                    length: 4,
                  },
                },
              ],
            },
          ],
        }),
      ),
    );

    expect(await computeMotisRoutes(batch)).toEqual({
      routes: [{ id: "tokyo", state: "fallback" }],
    });
  });
});

describe("MOTIS encoded geometry", () => {
  it("decodes the response precision into provider-neutral map points", () => {
    expect(decodePolyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@", 5)).toEqual([
      { lat: 38.5, lng: -120.2, altitude: 0 },
      { lat: 40.7, lng: -120.95, altitude: 0 },
      { lat: 43.252, lng: -126.453, altitude: 0 },
    ]);
  });
});
