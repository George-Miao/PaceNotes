import { afterEach, expect, it, vi } from "vitest";
import { encodeTripDocument } from "../collaboration/document";
import { createInitialSnapshot, itemForCreate } from "../trip/model";
import { tripPlaces, tripRoutes } from "./planner.server";

const query = vi.hoisted(() => vi.fn());
vi.mock("../../db/client", () => ({ sql: query }));
vi.mock("../../sync/hocuspocus", () => ({ hocuspocus: { documents: new Map() } }));
const tripId = "planner-trip-123456789";
const input = { tripId, language: "en" as const };
const day = "2027-03-10";
const snapshot = createInitialSnapshot(tripId, {
  startDate: day,
  endDate: day,
  destination: { placeId: "origin" },
  timeZone: "UTC",
});
const stop = itemForCreate("place", day, { place: { placeId: "station" } });
snapshot.items[stop.id] = stop;
snapshot.order.push(stop.id);
const rows = [{ data: encodeTripDocument(snapshot) }];
const places = { ...input, ids: ["station", "unrelated"] };
const routes = {
  ...input,
  legs: ["unrelated", "station"].map((to) => ({ from: "origin", to, mode: "DRIVING" as const })),
};

afterEach(() => {
  query.mockReset();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it("only pays for itinerary references, omits anonymous photo handles, and rechecks visibility on hits", async () => {
  vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", "visibility-key");
  const fetch = vi.fn(async (url: string) =>
    url.startsWith("https://places.")
      ? Response.json({
          id: "station",
          location: { latitude: 32, longitude: 130 },
          photos: [{ name: "places/station/photos/image" }],
        })
      : Response.json({
          routes: [
            {
              legs: [
                {
                  duration: "45s",
                  polyline: {
                    geoJsonLinestring: {
                      type: "LineString",
                      coordinates: [
                        [130, 32],
                        [131, 32],
                      ],
                    },
                  },
                },
              ],
            },
          ],
        }),
  );
  vi.stubGlobal("fetch", fetch);
  function allow() {
    query.mockResolvedValueOnce(rows).mockResolvedValueOnce({ count: 1 });
  }
  allow();
  const result = await tripPlaces(places, "signed-in");
  expect(result).toMatchObject([
    { placeId: "station", photos: [{ url: expect.stringMatching(/^\/place-photo\//) }] },
  ]);
  expect(JSON.stringify(result)).not.toMatch(/visibility-key|places\/station\/photos/);
  allow();
  expect(await tripPlaces(places, "anonymous")).toMatchObject([{ placeId: "station", photos: [] }]);
  allow();
  expect(await tripRoutes(routes, "anonymous")).toMatchObject([null, { durationMillis: 45_000 }]);
  query.mockResolvedValueOnce([]);
  expect(await tripPlaces(places, "anonymous")).toBeNull();
  query.mockResolvedValueOnce(rows).mockResolvedValueOnce({ count: 0 });
  expect(await tripRoutes(routes, "anonymous")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("does not call Google with an absent key or a server key that matches the browser key", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  vi.stubEnv("GOOGLE_MAPS_API_KEY", "public");
  for (const key of ["public", " public ", undefined]) {
    vi.stubEnv("GOOGLE_MAPS_SERVER_API_KEY", key);
    expect(await tripRoutes(routes, "unconfigured")).toBeNull();
    expect(await tripPlaces(places, "unconfigured")).toBeNull();
  }
  expect(fetch).not.toHaveBeenCalled();
});
