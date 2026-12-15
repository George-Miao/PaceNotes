import { afterEach, expect, it, vi } from "vitest";
import { reserveGoogleRequest } from "./budget.server";
import type { PlannerLeg } from "./planner-model";
import { plannerRoutes } from "./planner-routes.server";

vi.mock(import("./budget.server"), async (original) => ({
  ...(await original()),
  reserveGoogleRequest: vi.fn(() => true),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function leg(
  from: number,
  mode: PlannerLeg["mode"] = "WALKING",
  departureTime?: string,
): PlannerLeg {
  return { from: String(from), to: String(from + 1), mode, departureTime };
}

function providerLeg(id: number) {
  return {
    duration: `${id}.125s`,
    distanceMeters: id * 100,
    polyline: {
      geoJsonLinestring: {
        type: "LineString",
        coordinates: [
          [139, 35],
          [140, 36],
        ],
      },
    },
  };
}

function response(...legs: unknown[]) {
  return Response.json({ routes: [{ legs }] });
}

function stubRoutes() {
  type Stop = { placeId: string };
  const fetch = vi.fn(async (_url: string, init: RequestInit) => {
    const { origin, intermediates = [] }: { origin: Stop; intermediates?: Stop[] } = JSON.parse(
      String(init.body),
    );
    return response(
      ...[origin, ...intermediates].map(({ placeId }) => providerLeg(Number(placeId))),
    );
  });
  vi.stubGlobal("fetch", fetch);
  const bodies = () => fetch.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
  return { fetch, bodies };
}

it("reserves each cold leg once across duplicate and overlapping batches, then routes only edits", async () => {
  const { fetch, bodies } = stubRoutes();
  const [first, overlap] = await Promise.all([
    plannerRoutes("shared", "one", "ja", [leg(1), leg(2), leg(1)]),
    plannerRoutes("shared", "two", "ja", [leg(2), leg(3)]),
  ]);
  expect(first[0]).toEqual({
    durationMillis: 1125,
    distanceMeters: 100,
    geometryQuality: "detailed",
    path: [
      { lat: 35, lng: 139, altitude: 0 },
      { lat: 36, lng: 140, altitude: 0 },
    ],
  });
  expect(first[2]).toEqual(first[0]);
  expect(overlap.map((route) => route?.durationMillis)).toEqual([2125, 3125]);
  expect(await plannerRoutes("shared", "one", "ja", [leg(3), leg(1), leg(2)])).toEqual([
    overlap[1],
    first[0],
    first[1],
  ]);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[0]).toEqual([
    "https://routes.googleapis.com/directions/v2:computeRoutes",
    expect.objectContaining({
      method: "POST",
      redirect: "error",
      signal: expect.any(AbortSignal),
      headers: expect.objectContaining({
        "X-Goog-Api-Key": "shared",
        "X-Goog-FieldMask":
          "routes.legs.duration,routes.legs.distanceMeters,routes.legs.polyline.geoJsonLinestring",
      }),
    }),
  ]);
  expect(bodies()[0]).toMatchObject({
    languageCode: "ja",
    travelMode: "WALK",
    polylineEncoding: "GEO_JSON_LINESTRING",
    origin: { placeId: "1" },
    intermediates: [{ placeId: "2" }],
    destination: { placeId: "3" },
  });
  await plannerRoutes("shared", "one", "ja", [
    leg(1),
    { ...leg(2), to: "7" },
    { ...leg(7), to: "3" },
    leg(3),
  ]);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(bodies()[2]).toMatchObject({
    origin: { placeId: "2" },
    intermediates: [{ placeId: "7" }],
    destination: { placeId: "3" },
  });
  expect(vi.mocked(reserveGoogleRequest).mock.calls).toEqual([["one"], ["two"], ["one"]]);
});

const departure = "2030-01-02T09:00:00.000Z";

it("limits waypoint pricing and splits disconnected legs, mode changes, timed drives and transit", async () => {
  const { bodies } = stubRoutes();
  const input = [
    ...Array.from({ length: 12 }, (_, index) => leg(index)),
    leg(12, "DRIVING"),
    leg(13, "DRIVING"),
    leg(14, "DRIVING", departure),
    leg(15, "DRIVING"),
    leg(16, "TRANSIT"),
    leg(17, "TRANSIT", departure),
    leg(18),
    leg(20),
  ];
  const results = await plannerRoutes("mixed", "trip", "en", input);
  expect(results.map((route) => route?.distanceMeters)).toEqual(
    input.map(({ from }) => Number(from) * 100),
  );
  const calls = bodies();
  expect(
    calls.map((body) => [body.travelMode, body.origin.placeId, body.destination.placeId]),
  ).toEqual([
    ["WALK", "0", "11"],
    ["WALK", "11", "12"],
    ["DRIVE", "12", "14"],
    ["DRIVE", "14", "15"],
    ["DRIVE", "15", "16"],
    ["TRANSIT", "16", "17"],
    ["TRANSIT", "17", "18"],
    ["WALK", "18", "19"],
    ["WALK", "20", "21"],
  ]);
  expect(calls[0].intermediates).toHaveLength(10);
  expect(calls.filter((body) => body.departureTime)).toEqual([calls[3], calls[6]]);
  expect(calls[3].departureTime).toBe(departure);
  expect(calls.filter((body) => body.routingPreference)).toEqual([
    expect.objectContaining({
      travelMode: "DRIVE",
      routingPreference: "TRAFFIC_AWARE",
      departureTime: departure,
    }),
  ]);
});

it("keeps valid neighbors and retries only malformed legs on a later read", async () => {
  const { fetch, bodies } = stubRoutes();
  const valid = providerLeg(1);
  fetch.mockResolvedValueOnce(
    response(
      valid,
      { ...valid, duration: "-1s" },
      { ...valid, distanceMeters: -1 },
      {
        ...valid,
        polyline: {
          geoJsonLinestring: {
            type: "LineString",
            coordinates: [
              [1, 2],
              [1, 91],
            ],
          },
        },
      },
      providerLeg(5),
    ),
  );
  const read = () =>
    plannerRoutes("malformed", "trip", "en", [leg(1), leg(2), leg(3), leg(4), leg(5)]);
  expect((await read()).map((route) => route?.distanceMeters ?? null)).toEqual([
    100,
    null,
    null,
    null,
    500,
  ]);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect((await read()).map((route) => route?.distanceMeters)).toEqual([100, 200, 300, 400, 500]);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(bodies()[1]).toMatchObject({ origin: { placeId: "2" }, destination: { placeId: "5" } });
});

it("does not guess leg positions, retry failures, or spend quota for denied work", async () => {
  const { fetch } = stubRoutes();
  vi.mocked(reserveGoogleRequest).mockReturnValueOnce(false);
  fetch
    .mockResolvedValueOnce(response(providerLeg(1)))
    .mockRejectedValueOnce(new Error("private provider detail"))
    .mockResolvedValueOnce(new Response(null, { status: 429 }))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(new Response("bad json"));
  const read = () =>
    plannerRoutes("errors", "trip", "en", [
      leg(9),
      leg(1),
      leg(2),
      leg(4),
      leg(6),
      leg(8),
      leg(10),
    ]);
  expect(await read()).toEqual([null, null, null, null, null, null, null]);
  expect(fetch).toHaveBeenCalledTimes(5);
  expect((await read()).map((route) => route?.distanceMeters)).toEqual([
    900, 100, 200, 400, 600, 800, 1000,
  ]);
  expect(fetch).toHaveBeenCalledTimes(11);
});

it("expires transit and timed driving after five minutes but keeps static routes for a day", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const now = Date.parse("2030-01-01T00:00:00Z");
  vi.setSystemTime(now);
  const { fetch, bodies } = stubRoutes();
  const read = () =>
    plannerRoutes("expiry", "trip", "en", [
      leg(1),
      leg(2, "DRIVING"),
      leg(3, "DRIVING", departure),
      leg(4, "TRANSIT"),
    ]);
  await read();
  vi.setSystemTime(now + 299_999);
  await read();
  expect(fetch).toHaveBeenCalledTimes(4);
  vi.setSystemTime(now + 300_000);
  await read();
  expect(
    bodies()
      .slice(4)
      .map((body) => body.origin.placeId),
  ).toEqual(["3", "4"]);
  vi.setSystemTime(now + 86_400_000);
  await read();
  expect(fetch).toHaveBeenCalledTimes(10);
});

it("isolates changed credentials, departure, mode and language even while pending", async () => {
  const { fetch } = stubRoutes();
  const input = [leg(1, "TRANSIT", departure)];
  await Promise.all([
    plannerRoutes("first", "trip", "en", input),
    plannerRoutes("rotated", "trip", "en", input),
    plannerRoutes("first", "trip", "de", input),
    plannerRoutes("first", "trip", "en", [leg(1, "TRANSIT"), leg(1, "DRIVING", departure)]),
  ]);
  await plannerRoutes("rotated", "trip", "en", input);
  expect(fetch).toHaveBeenCalledTimes(5);
});

it("bounds provider concurrency across simultaneous batches without losing queued legs", async () => {
  const { fetch } = stubRoutes();
  const gate = Promise.withResolvers<void>();
  fetch.mockImplementation(async () => {
    await gate.promise;
    return response(providerLeg(1));
  });
  const reads = Array.from({ length: 30 }, (_, index) =>
    plannerRoutes("burst", "trip", "ja", [leg(index)]),
  );
  expect(fetch.mock.calls.length).toBeLessThan(reads.length);
  gate.resolve();
  expect((await Promise.all(reads)).flat().every(Boolean)).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(reads.length);
});
